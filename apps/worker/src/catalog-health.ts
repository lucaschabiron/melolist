import { db, sql } from "@melolist/db";
import { getQueueRedis } from "@melolist/queue";
import { progress, byteLimit, target } from "./enrich";
import { refreshMetadata } from "./metadata";

// Only aggregate the live catalogue. Never scan the provider snapshot or
// report account IDs, listening events or searches to Observability.
export async function health(base: string, daily: number) {
    const state = await progress(base);
    const {
        rows: [data],
    } = await db.execute<
        Record<
            | "studio"
            | "releases"
            | "artists"
            | "tagged"
            | "tracks_missing"
            | "covers_pending"
            | "portraits_missing"
            | "recordings"
            | "shared_recordings",
            number
        >
    >(sql`
 WITH artists AS MATERIALIZED (
    SELECT id,image_url FROM artist WHERE removed_at IS NULL AND merged_into_id IS NULL
 ), albums AS MATERIALIZED (
    SELECT g.id,g.cover_art_url,g.release_type='album' AND coalesce(cardinality(g.secondary_types),0)=0 AS studio
    FROM release_group g JOIN artists a ON a.id=g.artist_id
    WHERE g.removed_at IS NULL AND g.merged_into_id IS NULL
 ), links AS MATERIALIZED (
    SELECT DISTINCT r.release_group_id AS album,t.recording_id AS recording
    FROM release r JOIN albums g ON g.id=r.release_group_id
    JOIN release_medium m ON m.release_id=r.id JOIN release_track t ON t.medium_id=m.id
    WHERE r.removed_at IS NULL AND r.merged_into_id IS NULL AND t.recording_id IS NOT NULL
 ), recordings AS (SELECT recording,count(*) albums FROM links GROUP BY recording)
 SELECT count(*)::int AS releases,
 count(*) FILTER(WHERE studio)::int AS studio,
 count(*) FILTER(WHERE studio AND NOT coalesce(starts_with(g.cover_art_url,${base + "/"}),false))::int AS covers_pending,
 count(*) FILTER(WHERE studio AND l.album IS NULL)::int AS tracks_missing,
 count(*) FILTER(WHERE studio AND cardinality(d.genres)>0)::int AS tagged,
 (SELECT count(*)::int FROM artists) AS artists,
 (SELECT count(*)::int FROM artists WHERE image_url IS NULL) AS portraits_missing,
 (SELECT count(*)::int FROM recordings) AS recordings,
 (SELECT count(*)::int FROM recordings WHERE albums>1) AS shared_recordings
 FROM albums g LEFT JOIN (SELECT DISTINCT album FROM links) l ON l.album=g.id
 LEFT JOIN catalog_album_metadata d ON d.album_id=g.id`);
    return {
        message: "catalog.health",
        ...data!,
        ...state,
        daily,
        target,
        db_mb: Math.round(state.bytes / 1e6),
        db_limit_mb: byteLimit / 1e6,
    };
}

export function startHealth(base: string, daily: number, backfill: number) {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const redis = getQueueRedis();
    async function run() {
        let interval = 300000;
        try {
            if (
                !(
                    await db.execute(
                        sql`SELECT to_regclass('catalog_album_metadata') present`,
                    )
                ).rows[0]?.present
            ) {
                interval = 30000;
                return;
            }
            const summary = await health(base, daily);
            console.info(JSON.stringify(summary));
            if (
                backfill &&
                summary.bytes < byteLimit &&
                (await redis.set(
                    "catalog:metadata:lease",
                    "1",
                    "EX",
                    280,
                    "NX",
                ))
            )
                await refreshMetadata(backfill);
        } catch {
            console.warn("[catalog] health or metadata refresh deferred");
        } finally {
            if (!stopped) timer = setTimeout(run, interval);
        }
    }
    void run();
    return () => {
        stopped = true;
        clearTimeout(timer);
    };
}

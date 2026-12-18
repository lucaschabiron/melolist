import { db, sql, release } from "@melolist/db";
import { getQueueRedis, queuePortrait } from "@melolist/queue";
import {
    coverArtUrl,
    sampleEditions,
    type MbRelease,
} from "@melolist/musicbrainz";
import { measureSongs, refreshAudience, refreshSongs } from "./audience";
import { cacheImage, type imageStore } from "./images";
import { refreshNewReleases } from "./new-releases";
import { parseDate } from "./mappers";
import { insertTracks } from "./processors/fetch-releases";

type Store = NonNullable<ReturnType<typeof imageStore>>;
type Pick = {
    mbid: string;
    artist: string;
    cover: string | null;
    tracks: boolean;
    title: string;
};
const tracks = sql`EXISTS(SELECT 1 FROM release r JOIN release_medium m ON m.release_id=r.id
                JOIN release_track t ON t.medium_id=m.id WHERE r.release_group_id=g.id
                AND r.removed_at IS NULL AND r.merged_into_id IS NULL)`;
const target = 10000;
const byteLimit = 3650000000;
export function budget(value: string | undefined) {
    const n = Number(value);
    return Number.isInteger(n) && n > 0 ? Math.min(n, 250) : 0;
}
export function bestEdition(rows: MbRelease[]) {
    return rows
        .filter(
            (r) =>
                r.status === "Official" &&
                r.media?.length &&
                r.media.every(
                    (m) =>
                        m.tracks?.length &&
                        m["track-count"] === m.tracks.length &&
                        m.tracks.every((t) => t.title && t.recording?.id),
                ) &&
                r.media.reduce((n, m) => n + m.tracks!.length, 0) <= 40,
        )
        .sort(
            (a, b) =>
                Number(
                    /deluxe|bonus|expanded/i.test(
                        a.title + " " + a.disambiguation,
                    ),
                ) -
                    Number(
                        /deluxe|bonus|expanded/i.test(
                            b.title + " " + b.disambiguation,
                        ),
                    ) || (a.date || "9999").localeCompare(b.date || "9999"),
        )[0];
}

export async function progress(base: string) {
    const {
        rows: [state],
    } = await db.execute<{ ready: number; bytes: number; today: number }>(sql`
    SELECT count(*)::int ready,pg_database_size(current_database())::float8 AS bytes,
    (SELECT count(*)::int FROM catalog_audience WHERE kind='album' AND attempted_at>=date_trunc('day',now())) AS today
    FROM release_group g JOIN artist a ON a.id=g.artist_id
    WHERE g.release_type='album' AND coalesce(cardinality(g.secondary_types),0)=0
      AND a.removed_at IS NULL AND a.merged_into_id IS NULL AND g.removed_at IS NULL AND g.merged_into_id IS NULL
      AND starts_with(g.cover_art_url,${base + "/"}) AND ${tracks}`);
    return state!;
}

export async function shortlist(base: string, limit: number) {
    const { rows } = await db.execute<Pick>(sql`
    WITH pool AS MATERIALIZED (
        SELECT mbid,score FROM catalog_audience WHERE kind='album' AND listeners>=150
         AND measured_at>now()-interval '30 days'
         AND (attempted_at IS NULL OR attempted_at<now()-interval '7 days')
        ORDER BY score DESC,mbid LIMIT 12000
    ), candidates AS (
        SELECT s.mbid,b.artist_mbid AS artist,b.title,g.cover_art_url AS cover,
            ${tracks} AS tracks,s.score,g.id
        FROM pool s CROSS JOIN LATERAL (SELECT * FROM mb_catalog.album WHERE mbid=s.mbid LIMIT 1) b
        LEFT JOIN release_group g ON g.musicbrainz_id=b.mbid
        LEFT JOIN artist a ON a.musicbrainz_id=b.artist_mbid
        WHERE b.kind='album' AND coalesce(cardinality(b.secondary),0)=0 AND b.issued<=current_date
        AND g.removed_at IS NULL AND g.merged_into_id IS NULL AND g.releases_status IS DISTINCT FROM 'seeding'
        AND a.removed_at IS NULL AND a.merged_into_id IS NULL
        AND (g.id IS NULL OR (a.id=g.artist_id AND g.release_type='album' AND coalesce(cardinality(g.secondary_types),0)=0))
        AND (g.cover_art_url IS NULL OR starts_with(g.cover_art_url,${base + "/"}) OR starts_with(g.cover_art_url,'https://coverartarchive.org/'))
    )
    SELECT mbid,artist,cover,tracks,title FROM candidates WHERE NOT tracks OR NOT coalesce(starts_with(cover,${base + "/"}),false)
    ORDER BY score+CASE WHEN starts_with(cover,${base + "/"}) THEN 1.5 WHEN id IS NOT NULL THEN 1 ELSE 0 END DESC,mbid LIMIT ${limit}`);
    return rows;
}

// Only append a single complete edition. Keep 'pending' so a listener can
// still ask for all pressings, and never replace a member's chosen edition.
export async function saveAlbum(id: string, url: string, edition?: MbRelease) {
    await db.transaction(async (tx) => {
        await tx.execute(sql`
        INSERT INTO artist(musicbrainz_id,name,sort_name,disambiguation,country,founded_year,dissolved_year)
        SELECT a.mbid,a.name,coalesce(a.sort_name,a.name),a.comment,a.country,a.founded,a.dissolved
        FROM mb_catalog.artist a JOIN mb_catalog.album b ON b.artist_mbid=a.mbid WHERE b.mbid=${id}
        ON CONFLICT(musicbrainz_id) DO NOTHING`);
        await tx.execute(sql`
        INSERT INTO release_group(musicbrainz_id,artist_id,primary_artist_credit,title,release_type,secondary_types,first_release_date,cover_art_url,last_fetched_at,releases_status)
        SELECT b.mbid,a.id,coalesce(b.credit,a.name),b.title,'album','{}',b.issued,${url},now(),'pending'
        FROM mb_catalog.album b JOIN artist a ON a.musicbrainz_id=b.artist_mbid WHERE b.mbid=${id}
        AND b.kind='album' AND coalesce(cardinality(b.secondary),0)=0 AND b.issued<=current_date
        AND a.removed_at IS NULL AND a.merged_into_id IS NULL ON CONFLICT(musicbrainz_id) DO NOTHING`);
        const {
            rows: [group],
        } = await tx.execute<{ id: string; complete: boolean }>(sql`
            SELECT g.id,${tracks} AS complete FROM release_group g JOIN artist a ON a.id=g.artist_id
            WHERE g.musicbrainz_id=${id} AND g.removed_at IS NULL AND g.merged_into_id IS NULL
            AND a.removed_at IS NULL AND a.merged_into_id IS NULL AND g.releases_status IS DISTINCT FROM 'seeding'
            FOR UPDATE OF g`);
        if (!group) throw new Error("Album unavailable");
        if (!group.complete) {
            if (!edition) throw new Error("Missing edition");
            const [r] = await tx
                .insert(release)
                .values({
                    musicbrainzId: edition.id,
                    releaseGroupId: group.id,
                    title: edition.title,
                    status: "official",
                    releaseDate: parseDate(edition.date),
                    country: edition.country ?? null,
                    lastFetchedAt: new Date(),
                })
                .onConflictDoNothing()
                .returning({ id: release.id });
            if (!r) throw new Error("Edition conflict");
            await insertTracks(tx, r.id, edition);
        }
        await tx.execute(sql`UPDATE release_group SET cover_art_url=${url} WHERE id=${group.id}
            AND (cover_art_url IS NULL OR starts_with(cover_art_url,'https://coverartarchive.org/'))`);
    });
}
async function enrich(store: Store, pick: Pick) {
    const { mbid, cover } = pick;
    const edition = pick.tracks
        ? undefined
        : bestEdition(await sampleEditions(mbid));
    if (!pick.tracks && !edition) return "no complete edition";
    const job = { kind: "covers" as const, mbid };
    const url = cover?.startsWith(store.base + "/")
        ? cover
        : ((await cacheImage(store, job, coverArtUrl(mbid) + "-500")) ??
          (await cacheImage(store, job, coverArtUrl(mbid) + "-250")));
    if (!url) return "no cover";
    await saveAlbum(mbid, url, edition);
    await queuePortrait(pick.artist).catch(() =>
        console.warn("[enrich] portrait deferred"),
    );
    return "ready";
}

export function startEnrichment(store: Store) {
    const daily = budget(process.env.CATALOG_ENRICH_DAILY);
    if (!daily) return;
    const redis = getQueueRedis();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let delay = 15 * 60000;
    const lock = "catalog:enrich:lock";
    const refreshed = "catalog:enrich:measured:v2";
    async function run(token: string) {
        const state = await progress(store.base);
        console.info("[enrich] progress", JSON.stringify(state));
        if (state.bytes >= byteLimit) return;
        // The worker and API deploy independently. Wait for the API migration.
        if (
            !(
                await db.execute(
                    sql`SELECT to_regclass('catalog_new_release') present`,
                )
            ).rows[0]?.present
        ) {
            delay = 60000;
            return;
        }
        const today = new Date().toISOString().slice(0, 10);
        const fresh = "catalog:new-releases:v2";
        const remaining = await redis.ttl(fresh);
        if (remaining > 0) {
            delay = Math.min(delay, (remaining + 1) * 1000);
        } else {
            try {
                const incomplete = await refreshNewReleases(today);
                await redis.set(
                    fresh,
                    "1",
                    "EX",
                    incomplete ? 3 * 3600 : 12 * 3600,
                );
            } catch (e) {
                console.warn("[new-releases] deferred", diagnostic(e));
                const { rows } = await db.execute(
                    sql`SELECT 1 FROM catalog_new_release n JOIN release_group g ON g.id=n.release_group_id WHERE g.first_release_date BETWEEN current_date-27 AND current_date LIMIT 1`,
                );
                const retry = rows.length ? 1800 : 120;
                await redis.set(fresh, "retry", "EX", retry);
                delay = Math.min(delay, retry * 1000);
            }
        }
        const charts = "catalog:enrich:charts";
        if (!(await redis.exists(charts))) {
            try {
                await refreshSongs();
                await redis.set(charts, "1", "EX", 7 * 86400);
            } catch (e) {
                console.warn("[enrich] chart update deferred", diagnostic(e));
                await redis.set(charts, "retry", "EX", 3600);
            }
        }
        if (!(await redis.exists(refreshed))) {
            await refreshAudience(() => stopped);
            if (stopped || (await redis.get(lock)) !== token) return;
            await redis.set(refreshed, "1", "EX", 7 * 86400);
        }
        const count = Math.min(
            state.today < 20 ? 5 : 2,
            daily - state.today,
            target - state.ready,
        );
        if (count > 0) {
            delay = Math.min(delay, state.today < 20 ? 60000 : 12 * 60000);
            const picks = await shortlist(store.base, count);
            for (const p of picks) {
                if (stopped || (await redis.get(lock)) !== token) return;
                const updated =
                    await db.execute(sql`UPDATE catalog_audience SET attempted_at=now() WHERE kind='album' AND mbid=${p.mbid}
                    AND (attempted_at IS NULL OR attempted_at<now()-interval '7 days')`);
                if (!updated.rowCount) continue;
                try {
                    console.info("[enrich]", await enrich(store, p), p.title);
                } catch (e) {
                    console.warn("[enrich] deferred", p.title, diagnostic(e));
                    if ((e as { status?: number }).status === 503) break;
                }
            }
        }
        if (!stopped) await measureSongs();
    }
    function diagnostic(e: unknown) {
        if (!(e instanceof Error)) return "error";
        return /^(ListenBrainz|MusicBrainz|Image source|Public image|Edition conflict|Album unavailable)/.test(
            e.message,
        )
            ? e.message.slice(0, 100)
            : String((e.cause as { code?: string })?.code ?? e.name);
    }
    async function tick() {
        delay = 15 * 60000;
        const token = crypto.randomUUID();
        try {
            if (await redis.set(lock, token, "EX", 1200, "NX")) {
                try {
                    await run(token);
                } finally {
                    await redis.eval(
                        "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end",
                        1,
                        lock,
                        token,
                    );
                }
            }
        } catch (e) {
            console.warn("[enrich] paused", diagnostic(e));
        }
        if (!stopped) timer = setTimeout(tick, delay);
    }
    void tick();
    return () => {
        stopped = true;
        clearTimeout(timer);
    };
}

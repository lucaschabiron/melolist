import { db, sql, release, releaseMedium, releaseTrack } from "@melolist/db";
import { type MbRelease, sampleEditions } from "@melolist/musicbrainz";
import { getQueueRedis } from "@melolist/queue";
import { listen } from "./audience";
import { mapReleaseStatus, parseDate } from "./mappers";

type CachedGroup = {
    release_group?: { name: string };
    recording?: {
        release_mbid: string;
        mediums: {
            position: number;
            format?: string;
            name?: string;
            tracks: {
                position: number;
                name: string;
                recording_mbid: string;
                length?: number | null;
            }[];
        }[];
    };
};
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

// The edition used for artwork can be different from the one with the
// recordings. Only use the latter. The cache doesn't give its date or status.
export function cachedEdition(data?: CachedGroup): MbRelease | undefined {
    const source = data?.recording;
    const title = data?.release_group?.name;
    if (
        !source ||
        !title ||
        !uuid.test(source.release_mbid) ||
        !Array.isArray(source.mediums) ||
        !source.mediums.length
    )
        return;
    const media: NonNullable<MbRelease["media"]> = [];
    let count = 0;
    for (const medium of source.mediums) {
        if (
            medium.position !== media.length + 1 ||
            !Array.isArray(medium.tracks) ||
            !medium.tracks.length
        )
            return;
        count += medium.tracks.length;
        if (count > 150) return;
        const tracks = [];
        for (const t of medium.tracks) {
            if (
                t.position !== tracks.length + 1 ||
                !uuid.test(t.recording_mbid) ||
                !t.name?.trim()
            )
                return;
            tracks.push({
                position: t.position,
                title: t.name,
                length:
                    t.length &&
                    Number.isSafeInteger(t.length) &&
                    t.length > 0 &&
                    t.length < 2147483648
                        ? t.length
                        : null,
                recording: { id: t.recording_mbid },
            });
        }
        media.push({
            position: medium.position,
            format: medium.format || null,
            title: medium.name || null,
            "track-count": tracks.length,
            tracks,
        });
    }
    return { id: source.release_mbid, title, media };
}

export async function cachedTracklists(ids: string[]) {
    if (!ids.length) return new Map<string, MbRelease | undefined>();
    const data = await listen<Record<string, CachedGroup>>(
        "metadata/release_group/?inc=release+recording&release_group_mbids=" +
            ids.join(","),
    );
    return new Map(ids.map((id) => [id, cachedEdition(data[id])]));
}

export const hasTracks = sql`EXISTS(SELECT 1 FROM release r JOIN release_medium m ON m.release_id=r.id
                JOIN release_track t ON t.medium_id=m.id WHERE r.release_group_id=g.id
                AND r.removed_at IS NULL AND r.merged_into_id IS NULL)`;

// A preview is an actual edition, not a finished discography. The full import
// can later fill in the remaining metadata and editions using the same keys.
export async function savePreview(mbid: string, edition: MbRelease) {
    return db.transaction(async (tx) => {
        const {
            rows: [group],
        } = await tx.execute<{
            id: string;
        }>(sql`SELECT g.id FROM release_group g
            WHERE g.musicbrainz_id=${mbid} AND g.merged_into_id IS NULL AND g.removed_at IS NULL
            AND NOT ${hasTracks} FOR UPDATE`);
        if (!group) return false;
        return attachEdition(tx, group.id, edition);
    });
}

export async function attachEdition(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    groupId: string,
    edition: MbRelease,
) {
    const [row] = await tx
        .insert(release)
        .values({
            musicbrainzId: edition.id,
            releaseGroupId: groupId,
            title: edition.title,
            status: mapReleaseStatus(edition.status),
            releaseDate: parseDate(edition.date),
            country: edition.country ?? null,
            lastFetchedAt: new Date(),
        })
        .onConflictDoNothing()
        .returning({ id: release.id });
    // The metadata-only edition may already exist from an incomplete
    // response. Fill it only when it belongs here and has no media.
    const target =
        row ??
        (
            await tx.execute<{ id: string }>(sql`
            SELECT r.id FROM release r
            WHERE r.musicbrainz_id=${edition.id} AND r.release_group_id=${groupId}
              AND r.removed_at IS NULL AND r.merged_into_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM release_medium m WHERE m.release_id=r.id)
            FOR UPDATE`)
        ).rows[0];
    if (!target) return false;
    await insertTracks(tx, target.id, edition);
    return true;
}
export async function insertTracks(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    releaseId: string,
    r: MbRelease,
) {
    for (const medium of r.media ?? []) {
        const [mediumRow] = await tx
            .insert(releaseMedium)
            .values({
                releaseId: releaseId,
                position: medium.position,
                format: medium.format ?? null,
                title: medium.title ?? null,
                trackCount: medium["track-count"] ?? null,
            })
            .returning({ id: releaseMedium.id });

        if (medium.tracks?.length) {
            await tx.insert(releaseTrack).values(
                medium.tracks.map((track) => ({
                    mediumId: mediumRow!.id,
                    // Ingestion trigger resolves or creates a permanent recording.
                    recordingId: sql`default`,
                    musicbrainzId: track.id ?? null,
                    recordingMbid: track.recording?.id ?? null,
                    position: track.position,
                    number: track.number ?? null,
                    title: track.title,
                    lengthMs: track.length ?? track.recording?.length ?? null,
                })),
            );
        }
    }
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

// Interleave Discover with library and failed imports. If either pool runs
// out, the other gets the unused capacity. Only touch materialized albums.
export async function missingAlbums(limit: number, attempted: string[]) {
    const { rows } = await db.execute<{ mbid: string }>(sql`
        SELECT g.musicbrainz_id AS mbid
        FROM release_group g
        JOIN artist a ON g.artist_id=a.id
        LEFT JOIN catalog_new_release n ON n.release_group_id=g.id
        LEFT JOIN (SELECT release_group_id,count(*) AS listeners, max(rating) AS rating
            FROM user_library_item WHERE NOT archived GROUP BY release_group_id) l ON l.release_group_id=g.id
        WHERE g.removed_at IS NULL AND g.merged_into_id IS NULL AND a.removed_at IS NULL AND a.merged_into_id IS NULL
          AND g.musicbrainz_id IS NOT NULL AND g.releases_status IS DISTINCT FROM 'seeding'
          AND (n.release_group_id IS NOT NULL OR l.listeners IS NOT NULL OR g.releases_status='failed' OR g.release_type IN ('album','live','compilation','soundtrack','ep','mixtape'))
          AND NOT ${hasTracks}
          AND NOT (g.musicbrainz_id=ANY(${sql.param(attempted)}::uuid[]))
        ORDER BY (n.release_group_id IS NULL AND l.listeners IS NULL AND g.releases_status IS DISTINCT FROM 'failed'), row_number() OVER (
            PARTITION BY (n.release_group_id IS NOT NULL)
            ORDER BY (l.listeners IS NOT NULL) DESC, (g.releases_status='failed') DESC NULLS LAST, n.artist_listeners DESC NULLS LAST,
                l.listeners DESC NULLS LAST,l.rating DESC NULLS LAST,g.id
        ), (n.release_group_id IS NOT NULL) DESC
        LIMIT ${limit}`);
    return rows.map((r) => r.mbid);
}

export function startTracklists(daily: number, byteLimit: number) {
    if (!daily) return;
    const redis = getQueueRedis();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function tick() {
        let delay = 15 * 60000;
        try {
            const key = "tracklists:" + new Date().toISOString().slice(0, 10);
            const attempted = await redis.smembers(key);
            if (attempted.length >= daily) return;
            const {
                rows: [space],
            } = await db.execute(
                sql`SELECT pg_database_size(current_database()) < ${byteLimit} AS ok`,
            );
            if (!space?.ok) return;
            const ids = await missingAlbums(
                Math.min(daily - attempted.length, 25),
                attempted,
            );
            if (!ids.length) return;
            if (!(await redis.set("tracklists:batch", "1", "EX", 60, "NX"))) {
                delay = 65000;
                return;
            }
            const cached = await cachedTracklists(ids).catch(
                () => new Map<string, MbRelease>(),
            );
            let ready = 0,
                lookups = 0,
                failures = 0;
            const misses: string[] = [];
            for (const id of ids) {
                if (stopped) return;
                const edition = cached.get(id);
                if (!edition) {
                    misses.push(id);
                    continue;
                }
                if (await savePreview(id, edition)) ready++;
            }
            // Avoid exhausting the shared rate limit during provider outages.
            for (const id of misses) {
                if (stopped) return;
                lookups++;
                const editions = await sampleEditions(id).catch(() => null);
                if (!editions) {
                    if (++failures >= 3) break;
                    continue;
                }
                failures = 0;
                const edition = bestEdition(editions);
                if (edition && (await savePreview(id, edition))) ready++;
            }
            const checked = [
                ...ids.filter((id) => cached.get(id)),
                ...misses.slice(0, lookups),
            ];
            await redis.sadd(key, ...checked);
            await redis.expire(key, 2 * 86400);
            console.info(
                "[tracklists] saved",
                ready,
                "of",
                ids.length,
                "direct",
                lookups,
            );
            if (ids.length === 25)
                delay = failures >= 3 && !ready ? 180000 : 65000;
        } catch (e) {
            console.warn(
                "[tracklists] deferred",
                (e as { code?: string })?.code ?? "source unavailable",
            );
        } finally {
            if (!stopped) timer = setTimeout(tick, delay);
        }
    }
    void tick();
    return () => {
        stopped = true;
        clearTimeout(timer);
    };
}

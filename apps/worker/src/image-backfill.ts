import { db, sql } from "@melolist/db";
import { enqueueImage, type ImageJob } from "@melolist/queue";

const batch = 120;
// Never scan the raw provider snapshot. Walk the local catalogue by ID,
// including older R2 objects which predate responsive sizes. Advance even
// past missing covers. BullMQ deduplicates jobs across sweeps and replicas.
export async function candidates(base: string, after: string | null) {
    const cursor = after ? sql`AND id>${after}::uuid` : sql``;
    return (
        await db.execute<ImageJob & { id: string; src: string }>(sql`
        SELECT * FROM (
          SELECT id,musicbrainz_id mbid, 'covers' AS kind, cover_art_url AS src
          FROM release_group WHERE musicbrainz_id IS NOT NULL AND removed_at IS NULL AND merged_into_id IS NULL
          AND (cover_art_url='https://coverartarchive.org/release-group/'||musicbrainz_id||'/front'
               OR cover_art_url=${base + "/covers/"}||musicbrainz_id||'.webp') ${cursor}
          UNION ALL
          SELECT id,musicbrainz_id mbid,'artists' AS kind,image_url AS src
          FROM artist WHERE musicbrainz_id IS NOT NULL AND removed_at IS NULL AND merged_into_id IS NULL
          AND (image_url LIKE 'https://%.wikimedia.org/%' OR
              (starts_with(image_url,${base + "/artists/"}) AND image_url NOT LIKE '%-full.webp')) ${cursor}
        ) art ORDER BY id LIMIT ${batch}
    `)
    ).rows;
}

export function startImageBackfill(base: string) {
    let after: string | null = null;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function tick() {
        let delay = 600000;
        try {
            const rows = await candidates(base, after);
            await Promise.all(
                rows.map((row) => enqueueImage(row.kind, row.mbid, row.src)),
            );
            if (rows.length || after)
                console.info("[images] backfill candidates", rows.length);
            after = rows.length === batch ? rows[rows.length - 1]!.id : null;
            if (after) delay = 45000;
        } catch {
            console.warn("[images] backfill deferred");
            delay = 60000;
        }
        if (!stopped) timer = setTimeout(tick, delay);
    }
    void tick();
    return () => {
        stopped = true;
        clearTimeout(timer);
    };
}

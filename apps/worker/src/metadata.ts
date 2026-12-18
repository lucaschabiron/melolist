import { db, sql } from "@melolist/db";
import { enqueueImage, getQueueRedis } from "@melolist/queue";
import { coverArtUrl } from "@melolist/musicbrainz";
import { listen } from "./audience";

type Credit = { artist_mbid: string; rels?: Record<string, string> };
type Tag = { genre_mbid?: string; count: number; tag: string };
type Entry = {
    release_group?: { caa_release_mbid?: string };
    tag?: { release_group?: Tag[] };
    artist?: { artists?: Credit[] };
};
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

// Only genres explicitly attached to the record, never general artist tags.
export function albumGenres(tags: Tag[] = []) {
    const votes = new Map<string, number>();
    for (const t of tags) {
        if (
            !t.genre_mbid ||
            !uuid.test(t.genre_mbid) ||
            !Number.isInteger(t.count) ||
            t.count <= 0 ||
            typeof t.tag !== "string"
        )
            continue;
        const name = t.tag.toLowerCase().trim();
        if (!name || name.length > 80 || /[\x00-\x1f/?#]/.test(name)) continue;
        votes.set(name, Math.max(votes.get(name) ?? 0, t.count));
    }
    return [...votes]
        .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
        .slice(0, 4)
        .map(([name]) => name);
}
export function artistServices(credits: Credit[], artist: string) {
    const rels = credits.find((c) => c.artist_mbid === artist)?.rels ?? {};
    const result: Record<string, string> = {};
    const patterns = {
        deezer: /^https:\/\/(?:www\.)?deezer\.com\/(?:[a-z]{2}\/)?artist\/([1-9]\d{0,14})\/?$/,
        spotify: /^https:\/\/open\.spotify\.com\/artist\/([A-Za-z0-9]{22})\/?$/,
        youtube: /^https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})\/?$/,
        apple: /^https:\/\/music\.apple\.com\/(?:[a-z]{2}\/)?artist\/(?:[^/?]+\/)?([1-9]\d{0,17})\/?$/,
        tidal: /^https:\/\/tidal\.com\/(?:browse\/)?artist\/([1-9]\d{0,17})\/?$/,
    };
    for (const [service, pattern] of Object.entries(patterns)) {
        const ids = new Set(
            Object.values(rels)
                .map((url) => pattern.exec(url)?.[1])
                .filter(Boolean),
        );
        if (ids.size === 1) result[service] = [...ids][0]!;
    }
    return result;
}

// One metadata request per batch. A failed/missing result cannot starve the
// rest of the queue, erase a genre, or replace a member's chosen cover.
type Candidate = {
    id: string;
    mbid: string;
    artist: string | null;
    cover: string | null;
};
export async function refreshMetadata(daily: number) {
    const { rows } = await db.execute<Candidate>(sql`
 SELECT g.id,g.musicbrainz_id mbid,a.musicbrainz_id artist,g.cover_art_url cover
 FROM release_group g JOIN artist a ON g.artist_id=a.id
 LEFT JOIN catalog_album_metadata d ON d.album_id=g.id
 WHERE g.musicbrainz_id IS NOT NULL AND g.removed_at IS NULL AND g.merged_into_id IS NULL
 AND a.removed_at IS NULL AND a.merged_into_id IS NULL
 AND (d.checked_at IS NULL OR d.checked_at<now()-interval '30 days')
 ORDER BY (g.release_type='album' AND coalesce(cardinality(g.secondary_types),0)=0) DESC NULLS LAST,
 EXISTS(SELECT 1 FROM user_library_item x WHERE x.release_group_id=g.id AND x.heard AND NOT x.archived AND x.rating IS NOT NULL) DESC,
 d.checked_at NULLS FIRST,g.id
 LIMIT (SELECT greatest(0,least(25,${daily}::int-count(*))) FROM catalog_album_metadata WHERE checked_at>=date_trunc('day',now()))`);
    if (!rows.length) return;
    const data = await listen<Record<string, Entry>>(
        "metadata/release_group/?inc=release+artist+tag&release_group_mbids=" +
            rows.map((r) => r.mbid).join(","),
    );
    for (const row of rows) await saveMetadata(row, data[row.mbid]);
    console.info("[catalog] metadata checked", rows.length);
}
export async function saveMetadata(row: Candidate, item?: Entry) {
    const tags = item?.tag?.release_group;
    const genres = albumGenres(Array.isArray(tags) ? tags : []);
    const id = item?.release_group?.caa_release_mbid;
    const edition = id && uuid.test(id) ? id : null;
    await db.execute(sql`INSERT INTO catalog_album_metadata(album_id,genres,cover_edition)
     SELECT id,${sql.param(genres)}::text[],${edition}::uuid FROM release_group WHERE id=${row.id} AND musicbrainz_id=${row.mbid}
     ON CONFLICT(album_id) DO UPDATE SET checked_at=now(),
        genres=CASE WHEN cardinality(excluded.genres)>0 THEN excluded.genres ELSE catalog_album_metadata.genres END,
        cover_edition=coalesce(excluded.cover_edition,catalog_album_metadata.cover_edition)`);
    if (row.artist && Array.isArray(item?.artist?.artists)) {
        const hints = artistServices(item.artist.artists, row.artist);
        if (Object.keys(hints).length)
            await getQueueRedis().set(
                "catalog:services:" + row.artist,
                JSON.stringify(hints),
                "EX",
                45 * 86400,
            );
    }
    if (!row.cover || (edition && row.cover === coverArtUrl(row.mbid)))
        await enqueueImage("covers", row.mbid);
}

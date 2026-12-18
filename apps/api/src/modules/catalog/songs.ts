import { db, sql } from "@melolist/db";
import type { CatalogSong } from "@melolist/musicbrainz";
import { escapePattern } from "./ranking";

export type SongCandidate = CatalogSong & {
    artistKey: string;
    albumKey: string;
    audience: number;
    albumAudience: number;
    studio: boolean;
};

// Independent retrieval lanes ensure that a popular artist cannot crowd
// direct song hits out of the candidate set (or vice versa).
export async function searchSongs(
    query: string,
    artistIds: string[],
    albumIds: string[],
) {
    const q = sql`immutable_unaccent(lower(${query}))`;
    const key = sql`immutable_unaccent(lower(t.title))`;
    const prefix = escapePattern(query) + "%";
    const requests = [
        sql`(SELECT t.id FROM release_track t
        WHERE ${key} COLLATE "C" LIKE immutable_unaccent(lower(${prefix}))
        ORDER BY ${key} COLLATE "C" LIMIT 200)`,
    ];
    if (
        query.length >= 4 &&
        query.length <= 96 &&
        /[\p{L}\p{N}]{3}/u.test(query)
    ) {
        requests.push(sql`(SELECT t.id FROM release_track t
          WHERE ${key} % ${q} OR ${key} LIKE immutable_unaccent(lower(${"%" + prefix}))
          ORDER BY similarity(${key},${q}) DESC LIMIT 100)`);
    }
    // Probe both ends of a multiword query by title. Ranking will verify
    // the other part against the credited artist or the album.
    const words = query.replace(/\s+[-–—:/]\s+/g, " ").split(/\s+/);
    const fragments = new Set<string>();
    if (words.length <= 12)
        for (let i = 1; i < words.length; i++) {
            for (const part of [words.slice(0, i), words.slice(i)]) {
                const s = part.join(" ");
                if (s.length >= 2) fragments.add(s);
            }
        }
    if (fragments.size)
        requests.push(sql`(SELECT hit.id FROM jsonb_array_elements_text(${JSON.stringify([...fragments])}::jsonb) parts(label)
        CROSS JOIN LATERAL (SELECT t.id FROM release_track t WHERE ${key} COLLATE "C"=immutable_unaccent(lower(label)) LIMIT 24) hit)`);
    const scope = (values: string[]) =>
        sql.join(
            values.map((id) => sql`${id}::uuid`),
            sql`,`,
        );
    const related = [];
    if (artistIds.length)
        related.push(sql`g.artist_id IN (${scope(artistIds)})`);
    if (albumIds.length) related.push(sql`g.id IN (${scope(albumIds)})`);
    if (fragments.size)
        related.push(sql`g.artist_id IN (SELECT id FROM artist WHERE immutable_unaccent(lower(name)) IN (
        SELECT immutable_unaccent(lower(x)) FROM jsonb_array_elements_text(${JSON.stringify([...fragments])}::jsonb) parts(x)))`);
    if (related.length)
        requests.push(sql`(SELECT min(t.id::text)::uuid AS id FROM release_group g JOIN release r ON r.release_group_id=g.id
        JOIN release_medium m ON m.release_id=r.id JOIN release_track t ON t.medium_id=m.id
        LEFT JOIN catalog_audience s ON s.kind='recording' AND s.mbid=t.recording_mbid
        WHERE (${sql.join(related, sql` OR `)}) AND r.removed_at IS NULL AND r.merged_into_id IS NULL
        GROUP BY t.recording_id
        ORDER BY max(s.score) DESC NULLS LAST LIMIT 200)`);
    const { rows } = await db.execute<SongCandidate>(sql`
        WITH candidates AS MATERIALIZED (${sql.join(requests, sql` UNION `)})
        SELECT DISTINCT ON (t.recording_id) t.recording_id AS id, t.title, a.name AS artist,
            coalesce(a.musicbrainz_id,a.id) AS "artistKey",coalesce(g.musicbrainz_id,g.id) AS "albumKey",
            g.title AS album,g.cover_art_url AS image,coalesce(s.score,0) AS audience,
            coalesce(h.score,0) AS "albumAudience",
            g.release_type='album' AND coalesce(cardinality(g.secondary_types),0)=0 AS studio
        FROM candidates c JOIN release_track t ON t.id=c.id JOIN release_medium m ON m.id=t.medium_id
        JOIN release r ON r.id=m.release_id JOIN release_group g ON g.id=r.release_group_id
        JOIN artist a ON a.id=g.artist_id
        LEFT JOIN catalog_audience s ON s.kind='recording' AND s.mbid=t.recording_mbid
        LEFT JOIN catalog_audience h ON h.kind='album' AND h.mbid=g.musicbrainz_id
        WHERE r.removed_at IS NULL AND r.merged_into_id IS NULL
          AND g.removed_at IS NULL AND g.merged_into_id IS NULL
          AND a.removed_at IS NULL AND a.merged_into_id IS NULL
        ORDER BY t.recording_id, (${key}=${q}) DESC,studio DESC, h.score DESC NULLS LAST,
            (r.status='official') DESC NULLS LAST,g.first_release_date,t.id`);
    return rows;
}

const chartSource = sql`chart_recording c
    LEFT JOIN release_group g ON g.musicbrainz_id=c.album_mbid
    LEFT JOIN artist a ON a.musicbrainz_id=c.artist_mbid`;
const active = sql`g.removed_at IS NULL AND g.merged_into_id IS NULL AND a.removed_at IS NULL AND a.merged_into_id IS NULL`;
const cover = sql`coalesce(g.cover_art_url,'https://coverartarchive.org/release-group/'||c.album_mbid||'/front')`;
export async function chartAlbum(recordingId: string) {
    const { rows } = await db.execute<{
        id: string;
        title: string;
        artist: string;
        artistId: string;
        image: string;
        date: string;
        kind: string;
        song: string;
    }>(sql`
        SELECT coalesce(g.id,c.album_mbid) AS id,c.album AS title,c.artist,coalesce(a.id,c.artist_mbid) AS "artistId",
        ${cover} AS image,c.issued::text AS date,'album' AS kind,c.title AS song FROM ${chartSource}
        WHERE c.recording_id=${recordingId} AND ${active}`);
    return rows[0];
}

// The chart index also covers records whose complete edition is still in
// the import queue. The recording id stays stable across the handover.
export async function chartSongs(
    query: string,
    artistKeys: string[],
    albumKeys: string[],
) {
    const q = sql`immutable_unaccent(lower(${query}))`;
    const prefix = escapePattern(query) + "%";
    const { rows } = await db.execute<SongCandidate>(sql`
        WITH picks AS MATERIALIZED (
            SELECT c.recording_id FROM chart_recording c
            WHERE c.artist_mbid IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(artistKeys)}::jsonb))
               OR c.album_mbid IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(albumKeys)}::jsonb))
               OR immutable_unaccent(lower(c.title)) LIKE immutable_unaccent(lower(${prefix}))
               OR immutable_unaccent(lower(c.title)) % ${q}
               OR immutable_unaccent(lower(c.artist||' '||c.title)) % ${q}
            ORDER BY similarity(immutable_unaccent(lower(c.title)),${q}) DESC,c.recording_id LIMIT 120
        )
        SELECT c.recording_id AS id,c.title,c.artist,c.artist_mbid AS "artistKey",c.album_mbid AS "albumKey",c.album,
            ${cover} AS image,s.score AS audience,coalesce(h.score,0) AS "albumAudience",true AS studio
        FROM ${chartSource} JOIN picks p ON c.recording_id=p.recording_id JOIN catalog_identifier i
        ON i.recording_id=c.recording_id AND i.provider='musicbrainz' AND i.kind='recording'
        JOIN catalog_audience s ON s.kind='recording' AND s.mbid=i.external_id::uuid
        LEFT JOIN catalog_audience h ON h.kind='album' AND h.mbid=c.album_mbid
        WHERE ${active}`);
    return rows;
}

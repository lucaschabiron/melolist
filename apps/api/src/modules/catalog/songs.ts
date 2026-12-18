import { db, sql } from "@melolist/db";
import type { CatalogSong } from "@melolist/musicbrainz";
import { escapePattern } from "./ranking";

// Rank actual recordings. A different edition of the same song should not
// take up another slot. Never link to an unmaterialised track.
export async function searchSongs(query: string, artistId?: string | null) {
    if (!artistId && query.length < 3) return [];
    const filter = artistId
        ? sql`a.id=${artistId} AND g.release_type='album' AND coalesce(cardinality(g.secondary_types),0)=0`
        : sql`lower(t.title) COLLATE "C" LIKE lower(${escapePattern(query) + "%"})`;
    const { rows } = await db.execute<CatalogSong>(sql`
        WITH picks AS (
            SELECT DISTINCT ON (a.id,lower(t.title)) t.recording_id AS id, t.title, a.name AS artist,
            g.title AS album,g.cover_art_url AS image,s.score, t.position, g.first_release_date AS issued
            FROM release_track t JOIN release_medium m ON m.id=t.medium_id
            JOIN release r ON r.id=m.release_id JOIN release_group g ON g.id=r.release_group_id
            JOIN artist a ON a.id=g.artist_id
            LEFT JOIN catalog_audience s ON s.kind='recording' AND s.mbid=t.recording_mbid
            WHERE ${filter} AND r.removed_at IS NULL AND r.merged_into_id IS NULL
              AND g.removed_at IS NULL AND g.merged_into_id IS NULL
              AND a.removed_at IS NULL AND a.merged_into_id IS NULL
            ORDER BY a.id, lower(t.title), s.score DESC NULLS LAST, (r.status='official') DESC NULLS LAST,
                g.first_release_date,t.position,t.recording_id
        ) SELECT id,title,artist,album,image,coalesce(score>0,false) AS measured FROM picks
        ORDER BY (lower(title)=lower(${query})) DESC,score DESC NULLS LAST,position,issued,id LIMIT 20`);
    return rows;
}

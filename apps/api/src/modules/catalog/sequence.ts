import { db, sql } from "@melolist/db";

// Keep navigation on the exact pressing, even across a disc boundary.
// A recording can appear twice on one edition, so anchor on the track row.
export async function albumSequence(
    album: string,
    recording: string,
    track?: string,
) {
    const { rows } = await db.execute<{
        id: string | null;
        trackId: string;
        edition: string;
        title: string;
        ms: number | null;
        position: number;
        total: number;
        current: boolean;
    }>(sql`
        WITH anchor AS (
            SELECT t.id, r.id AS edition
            FROM release r JOIN release_medium m ON m.release_id=r.id
            JOIN release_track t ON t.medium_id=m.id
            WHERE r.release_group_id=${album} AND t.recording_id=${recording}
              AND r.removed_at IS NULL AND r.merged_into_id IS NULL
              ${track ? sql`AND t.id=${track}` : sql``}
            ORDER BY r.release_date, r.id, m.position, t.position, t.id LIMIT 1
        ), tracks AS (
            SELECT t.recording_id AS id, t.id AS "trackId", a.edition,
                t.title, t.length_ms AS ms, t.id=a.id AS current,
                row_number() OVER (ORDER BY m.position,t.position,t.id)::int AS position,
                count(*) OVER ()::int AS total
            FROM anchor a JOIN release_medium m ON m.release_id=a.edition
            JOIN release_track t ON t.medium_id=m.id
        )
        SELECT * FROM tracks WHERE abs(position-(SELECT position FROM tracks WHERE current))<=2
        ORDER BY position`);
    return rows;
}

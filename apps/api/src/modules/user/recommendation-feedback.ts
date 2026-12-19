import { db, sql } from "@melolist/db";
import { discoverable } from "./social";

export type Reason = "artist" | "genre" | "listeners" | "recent" | "explore";

// The album has already been resolved to a local ID. An open is only an
// attribution marker, never a like. Replays cannot inflate the evidence or
// undo a dismissal. Restore the original marker on undo, if there was one.
export async function recordFeedback(
    viewer: string,
    album: string,
    feedback: { action: "undo" } | { action: "open" | "hide"; reason: Reason },
) {
    if (feedback.action === "undo") {
        await db.transaction(async (tx) => {
            await tx.execute(
                sql`DELETE FROM recommendation_feedback WHERE user_id=${viewer} AND album_id=${album} AND opened_at IS NULL`,
            );
            await tx.execute(sql`UPDATE recommendation_feedback SET hidden_at=NULL
                WHERE user_id=${viewer} AND album_id=${album} AND opened_at IS NOT NULL AND hidden_at IS NOT NULL`);
        });
        return;
    }
    const hide = feedback.action === "hide";
    await db.execute(sql`
        INSERT INTO recommendation_feedback(user_id,album_id,reason,opened_at,hidden_at)
        SELECT ${viewer},${album},${feedback.reason},
            CASE WHEN NOT ${hide} THEN now() END, CASE WHEN ${hide} THEN now() END
        WHERE ${hide} OR NOT EXISTS(
            SELECT 1 FROM user_library_item WHERE user_id=${viewer} AND release_group_id=${album}
            AND (heard OR archived OR rating IS NOT NULL OR favorite))
        ON CONFLICT(user_id,album_id) DO UPDATE SET
            hidden_at=excluded.hidden_at,
            opened_at=coalesce(excluded.opened_at,recommendation_feedback.opened_at),
            reason=CASE WHEN excluded.hidden_at IS NULL THEN excluded.reason ELSE recommendation_feedback.reason END
        WHERE recommendation_feedback.hidden_at IS NULL
          AND (excluded.hidden_at IS NOT NULL OR recommendation_feedback.opened_at < now()-interval '90 days')`);
    await db.execute(sql`DELETE FROM recommendation_feedback WHERE user_id=${viewer}
        AND hidden_at IS NULL AND opened_at < now()-interval '90 days'`);
}

// Agreement on common ratings, with shrinkage for small overlaps. Require
// at least one shared enthusiasm and only draw on visible, verified members.
// The only values passed to the ranker are album IDs and aggregate scores.
export function listenerScores(viewer: string) {
    return sql`
    WITH neighbors AS (
        SELECT other.user_id,
            (1-avg(abs(mine.rating-other.rating))/25.0) * count(*)/(count(*)+5.0) AS similarity
        FROM user_library_item mine
        JOIN user_library_item other ON other.release_group_id=mine.release_group_id
        JOIN "user" u ON u.id=other.user_id LEFT JOIN user_profile p ON p."userId"=u.id
        WHERE mine.user_id=${viewer} AND other.user_id<>mine.user_id AND ${discoverable}
          AND mine.heard AND NOT mine.archived AND mine.rating IS NOT NULL
          AND other.heard AND NOT other.archived AND other.rating IS NOT NULL
        GROUP BY other.user_id
        HAVING count(*)>=3 AND avg(abs(mine.rating-other.rating))<20
           AND bool_or(mine.rating>=70 AND other.rating>=70)
        ORDER BY similarity DESC,other.user_id LIMIT 40
    )
    SELECT l.release_group_id AS id,
        3*tanh(sum(n.similarity*(l.rating-70)/20.0)::float) AS boost
    FROM neighbors n JOIN user_library_item l ON l.user_id=n.user_id
    WHERE l.heard AND NOT l.archived AND l.rating>=80
    GROUP BY l.release_group_id`;
}

// Live outcomes, not an append-only event stream. Corrections, archives and
// undo affect the next ranking. Decay over 30 days and shrink toward zero
// until there is repeated evidence. Limit any channel's adjustment to ±1.
export function learnedPreferences(viewer: string) {
    return sql`
    WITH outcomes AS (
        SELECT f.reason,
            power(0.5,extract(epoch FROM now()-coalesce(f.hidden_at,f.opened_at))/2592000.0) AS weight,
            CASE WHEN f.hidden_at IS NOT NULL THEN -0.5
                 WHEN l.heard AND NOT l.archived AND l.updated_at>=f.opened_at THEN
                    CASE WHEN l.favorite OR l.rating>=70 THEN 1 WHEN l.rating<50 THEN -1 END
            END AS reward
        FROM recommendation_feedback f
        LEFT JOIN user_library_item l ON l.user_id=f.user_id AND l.release_group_id=f.album_id
        WHERE f.user_id=${viewer} AND coalesce(f.hidden_at,f.opened_at)>=now()-interval '90 days'
    )
    SELECT reason,(sum(weight*reward)/(3+sum(weight)))::float AS adjustment
    FROM outcomes WHERE reward IS NOT NULL GROUP BY reason`;
}

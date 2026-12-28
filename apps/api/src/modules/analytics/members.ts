import { db, sql } from "@melolist/db";
import { z } from "zod";

export const membersQuery = z
    .object({
        kind: z.literal("members"),
        days: z.enum(["1", "7", "30"]).default("7"),
    })
    .strict();

type Counts = {
    registrations: number;
    verified: number;
    activated: number;
    active: number;
};
type Period = z.infer<typeof membersQuery>;

// No session, visit or profile joins. The auth table uses UTC timestamps
// without a time zone. Contributions store instants, including diary creation.
export async function membersReport(q: Period, owner: string) {
    const {
        rows: [totals],
    } = await db.execute<
        Counts & {
            daily: Array<Counts & { day: string }>;
            contributors: {
                library: number;
                diary: number;
                reviews: number;
                ratings: number;
            };
        }
    >(sql`
        WITH bounds AS (
            SELECT (now() AT TIME ZONE 'UTC')::date AS today,
                (now() AT TIME ZONE 'UTC')::date - ${Number(q.days) - 1}::int AS first_day
        ), days AS (
            SELECT first_day + n AS day FROM bounds,
                generate_series(0, today - first_day) n
        ), accounts AS (
            SELECT id, created_at::date AS joined, email_verified
            FROM "user" WHERE id <> ${owner} AND created_at <= now() AT TIME ZONE 'UTC'
        ), contributions AS (
            SELECT user_id, created_at, 'library' AS kind FROM user_library_item
            UNION ALL SELECT user_id, created_at, 'diary' FROM diary_entry
            UNION ALL SELECT user_id, created_at, 'ratings' FROM user_track_rating
            UNION ALL SELECT user_id, created_at, 'reviews' FROM user_review
        ), activity AS (
            SELECT DISTINCT user_id, (created_at AT TIME ZONE 'UTC')::date AS day, kind
            FROM contributions JOIN accounts ON accounts.id=user_id CROSS JOIN bounds
            WHERE email_verified AND created_at >= first_day::timestamp AT TIME ZONE 'UTC'
                AND created_at <= now()
        ), cohort AS (
            SELECT joined, count(*)::int AS registrations,
                count(*) FILTER (WHERE email_verified)::int AS verified,
                count(active.user_id)::int AS activated
            FROM accounts CROSS JOIN bounds
            LEFT JOIN (SELECT DISTINCT user_id FROM activity) active ON active.user_id=accounts.id
            WHERE joined >= first_day GROUP BY joined
        ), daily AS (
            SELECT days.day, coalesce(registrations,0) AS registrations,
                coalesce(verified,0) AS verified, coalesce(activated,0) AS activated,
                coalesce(active,0) AS active
            FROM days LEFT JOIN cohort ON joined=days.day
            LEFT JOIN (SELECT day, count(DISTINCT user_id)::int AS active FROM activity GROUP BY day)
                contributors ON contributors.day=days.day
        )
        SELECT sum(registrations)::int AS registrations, sum(verified)::int AS verified,
            sum(activated)::int AS activated,
            (SELECT count(DISTINCT user_id)::int FROM activity) AS active,
            (SELECT json_build_object(
                'library',count(DISTINCT user_id) FILTER (WHERE kind='library'),
                'diary',count(DISTINCT user_id) FILTER (WHERE kind='diary'),
                'ratings',count(DISTINCT user_id) FILTER (WHERE kind='ratings'),
                'reviews',count(DISTINCT user_id) FILTER (WHERE kind='reviews')
            ) FROM activity) AS contributors,
            json_agg(daily ORDER BY day) AS daily
        FROM daily
    `);
    if (!totals) throw new Error("Missing membership summary");
    const { contributors, ...counts } = totals;
    return { ...q, ...counts, contributorsByType: contributors };
}

export type MembersReport = Awaited<ReturnType<typeof membersReport>>;

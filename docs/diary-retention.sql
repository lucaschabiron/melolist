-- One row per confirmed diary insert, including dated ratings and reviews.
-- Never use the editable listening date to infer when someone came back.
WITH logs AS (
    SELECT user_id, created_at, min(created_at) OVER (PARTITION BY user_id) AS first_at
    FROM diary_entry
    WHERE created_at <= now()
), listeners AS (
    SELECT user_id, first_at, count(*) AS entries,
        bool_or((created_at AT TIME ZONE 'UTC')::date > (first_at AT TIME ZONE 'UTC')::date
            AND created_at < first_at + interval '168 hours') AS returned
    FROM logs
    GROUP BY user_id, first_at
), totals AS (
    SELECT coalesce(sum(entries), 0) AS confirmed_listens,
        count(*) FILTER (WHERE first_at <= now() - interval '168 hours' AND returned) AS numerator,
        count(*) FILTER (WHERE first_at <= now() - interval '168 hours') AS denominator
    FROM listeners
)
SELECT confirmed_listens, numerator, denominator,
    round(100.0 * numerator / nullif(denominator, 0), 2) AS return_percent
FROM totals;

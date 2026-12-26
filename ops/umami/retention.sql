-- Umami 3.5 PostgreSQL, never the application database. Run with psql -X -v ON_ERROR_STOP=1.
BEGIN;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '3min';
SET LOCAL search_path = pg_catalog;
SELECT pg_advisory_xact_lock(631299, 1);

CREATE SCHEMA IF NOT EXISTS melolist_stats;
CREATE TABLE IF NOT EXISTS melolist_stats.archive (
    month date PRIMARY KEY,
    pageviews bigint NOT NULL,
    actions bigint NOT NULL,
    visits bigint NOT NULL,
    sessions bigint NOT NULL
);

DO $retention$
DECLARE
    site uuid;
    cutoff timestamptz := transaction_timestamp() - interval '1 year';
BEGIN
    -- A missing or ambiguous site must abort the entire run.
    SELECT website_id INTO STRICT site FROM public.website
    WHERE domain = 'melolist.com' AND deleted_at IS NULL FOR SHARE;

    IF EXISTS (SELECT FROM public.website_event WHERE website_id=site AND created_at IS NULL)
        OR EXISTS (SELECT FROM public.session WHERE website_id=site AND created_at IS NULL)
        OR EXISTS (SELECT FROM public.session_data WHERE website_id=site AND created_at IS NULL)
        OR EXISTS (SELECT FROM public.session_link WHERE website_id=site AND created_at IS NULL)
        OR EXISTS (SELECT FROM public.event_data WHERE website_id=site AND created_at IS NULL)
        OR EXISTS (SELECT FROM public.revenue WHERE website_id=site AND created_at IS NULL)
        OR EXISTS (SELECT FROM public.session_replay_saved WHERE website_id=site AND created_at IS NULL) THEN
        RAISE EXCEPTION 'Cannot age undated Umami data';
    END IF;

    -- Properties can be written later than their parent event.
    DELETE FROM public.event_data d WHERE d.website_id=site AND (
        d.created_at < cutoff OR EXISTS (
            SELECT FROM public.website_event e WHERE e.website_id=site
            AND e.event_id=d.website_event_id AND e.created_at < cutoff
        )
    );
    DELETE FROM public.revenue r WHERE r.website_id=site AND (
        r.created_at < cutoff OR EXISTS (
            SELECT FROM public.website_event e WHERE e.website_id=site
            AND e.event_id=r.event_id AND e.created_at < cutoff
        )
    );

    -- Count a visit/session on expiry of its LAST page view in that UTC month.
    -- Until then the live side of the view counts it. No ID enters the archive.
    WITH expired AS (
        DELETE FROM public.website_event
        WHERE website_id=site AND created_at < cutoff
        RETURNING date_trunc('month', created_at)::date AS month, event_type, visit_id, session_id
    ), retained AS MATERIALIZED (
        SELECT visit_id, session_id FROM public.website_event
        WHERE website_id=site AND event_type=1 AND created_at >= cutoff
          AND created_at < date_trunc('month', cutoff) + interval '1 month'
    )
    INSERT INTO melolist_stats.archive AS a (month, pageviews, actions, visits, sessions)
    SELECT month,
        count(*) FILTER (WHERE event_type=1),
        count(*) FILTER (WHERE event_type=2),
        count(DISTINCT visit_id) FILTER (WHERE event_type=1 AND
            (month < date_trunc('month', cutoff) OR visit_id NOT IN (SELECT visit_id FROM retained))),
        count(DISTINCT session_id) FILTER (WHERE event_type=1 AND
            (month < date_trunc('month', cutoff) OR session_id NOT IN (SELECT session_id FROM retained)))
    FROM expired GROUP BY month
    ON CONFLICT (month) DO UPDATE SET
        pageviews=a.pageviews + excluded.pageviews,
        actions=a.actions + excluded.actions,
        visits=a.visits + excluded.visits,
        sessions=a.sessions + excluded.sessions;

    DELETE FROM public.session_data WHERE website_id=site AND created_at < cutoff;
    DELETE FROM public.session_link WHERE website_id=site AND created_at < cutoff;
    DELETE FROM public.heatmap_event WHERE website_id=site AND created_at < cutoff;
    DELETE FROM public.session_replay WHERE website_id=site AND started_at < cutoff;
    DELETE FROM public.session_replay_saved WHERE website_id=site AND created_at < cutoff;
    DELETE FROM public.error_event WHERE website_id=site AND created_at < cutoff;
    DELETE FROM public.error_issue i WHERE i.website_id=site AND i.created_at < cutoff
        AND NOT EXISTS (SELECT FROM public.error_event e WHERE e.website_id=site AND e.issue_id=i.issue_id);
    DELETE FROM public.error_rate_limit WHERE website_id=site AND bucket < cutoff;

    -- An old session may still have recent events. Keep only the join key and
    -- the earliest retained timestamp so Umami can still count those events.
    UPDATE public.session s
    SET browser=NULL, os=NULL, device=NULL, screen=NULL, language=NULL,
        country=NULL, region=NULL, city=NULL, distinct_id=NULL, created_at=f.first_seen
    FROM (
        SELECT e.session_id, min(e.created_at) AS first_seen
        FROM public.website_event e JOIN public.session old USING (website_id, session_id)
        WHERE e.website_id=site AND old.created_at < cutoff GROUP BY e.session_id
    ) f
    WHERE s.website_id=site AND s.session_id=f.session_id AND s.created_at < cutoff;
    DELETE FROM public.session WHERE website_id=site AND created_at < cutoff;
END
$retention$;

-- Each row is a whole-site UTC month. The active database and the archive
-- partition the same counters even when the daily cutoff is mid-month.
CREATE OR REPLACE VIEW melolist_stats.monthly AS
WITH live AS (
    SELECT date_trunc('month', e.created_at AT TIME ZONE 'UTC')::date AS month,
        count(*) FILTER (WHERE e.event_type=1) AS pageviews,
        count(*) FILTER (WHERE e.event_type=2) AS actions,
        count(DISTINCT e.visit_id) FILTER (WHERE e.event_type=1) AS visits,
        count(DISTINCT e.session_id) FILTER (WHERE e.event_type=1) AS sessions
    FROM public.website_event e JOIN public.website w USING (website_id)
    WHERE w.domain='melolist.com' AND w.deleted_at IS NULL GROUP BY 1
)
SELECT month, sum(pageviews)::bigint AS pageviews, sum(actions)::bigint AS actions,
    sum(visits)::bigint AS visits, sum(sessions)::bigint AS sessions
FROM (TABLE melolist_stats.archive UNION ALL TABLE live) totals
GROUP BY month;

COMMIT;

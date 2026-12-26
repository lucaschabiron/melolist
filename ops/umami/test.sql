-- Run with psql -X -f test.sql in a NEW, empty, local umami_retention_test database.
\set ON_ERROR_STOP on
DO $$
BEGIN
    IF current_database() <> 'umami_retention_test'
       OR coalesce(host(inet_server_addr()), '127.0.0.1') NOT IN ('127.0.0.1', '::1')
       OR to_regclass('public.website') IS NOT NULL THEN
        RAISE EXCEPTION 'An empty local umami_retention_test database is required';
    END IF;
END $$;
SET TIME ZONE 'UTC';
CREATE TABLE website (website_id uuid PRIMARY KEY, domain text, deleted_at timestamptz);
CREATE TABLE website_event (
    website_id uuid, event_id uuid PRIMARY KEY, session_id uuid, visit_id uuid,
    created_at timestamptz, event_type int, url_path text
);
CREATE TABLE session (
    website_id uuid, session_id uuid PRIMARY KEY, created_at timestamptz, browser text,
    os text, device text, screen text, language text, country text, region text, city text, distinct_id text
);
CREATE TABLE event_data (website_id uuid, website_event_id uuid, created_at timestamptz);
CREATE TABLE session_data (website_id uuid, session_id uuid, created_at timestamptz);
CREATE TABLE session_link (LIKE session_data);
CREATE TABLE heatmap_event (LIKE session_data);
CREATE TABLE session_replay (LIKE session_data, visit_id uuid, started_at timestamptz);
CREATE TABLE session_replay_saved (website_id uuid, visit_id uuid, created_at timestamptz);
CREATE TABLE revenue (website_id uuid, event_id uuid, created_at timestamptz);
CREATE TABLE error_event (website_id uuid, issue_id uuid, created_at timestamptz);
CREATE TABLE error_issue (LIKE error_event);
CREATE TABLE error_rate_limit (website_id uuid, bucket timestamptz);

DO $$
DECLARE
    site uuid := gen_random_uuid();
    other_site uuid := gen_random_uuid();
    s uuid := gen_random_uuid();
    t uuid := gen_random_uuid();
    v uuid := gen_random_uuid();
    e uuid := gen_random_uuid();
    old timestamptz := '2001-02-01 11:10:00+00';
    boundary timestamptz := now() - interval '1 year';
BEGIN
    INSERT INTO website VALUES (site, 'melolist.com', null), (other_site, 'example.org', null);
    INSERT INTO session (website_id, session_id, created_at, city, distinct_id) VALUES
        (site, s, old, 'Private', 'old'), (site, t, old, 'Private', 'overlap');
    INSERT INTO website_event VALUES
        (site, e, s, v, old, 1, '/private'),
        (site, gen_random_uuid(), s, v, old, 1, '/private'),
        (site, gen_random_uuid(), s, v, old, 2, '/private'),
        (site, gen_random_uuid(), t, gen_random_uuid(), old, 1, '/private'),
        (site, gen_random_uuid(), t, v, boundary - interval '1 minute', 1, '/expired'),
        (site, gen_random_uuid(), t, v, boundary + interval '1 hour', 1, '/recent'),
        (other_site, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), old, 1, '/other');
    INSERT INTO event_data VALUES (site, e, now()), (other_site, e, old);
    INSERT INTO session_data VALUES (site,s,old), (site,t,now()), (other_site,s,old);
    INSERT INTO session_link VALUES (site,s,old);
    INSERT INTO session_replay VALUES (site,s,old,v,old);
    INSERT INTO session_replay_saved VALUES (site,v,old);
    INSERT INTO heatmap_event VALUES (site,s,old);
    INSERT INTO revenue VALUES (site,e,old);
    INSERT INTO error_event VALUES (site,e,old);
    INSERT INTO error_issue VALUES (site,e,old);
    INSERT INTO error_rate_limit VALUES (site,old);
END $$;

CREATE TEMP TABLE expected AS
SELECT date_trunc('month', created_at)::date AS month,
    count(*) FILTER (WHERE event_type=1) AS pageviews,
    count(*) FILTER (WHERE event_type=2) AS actions,
    count(DISTINCT visit_id) FILTER (WHERE event_type=1) AS visits,
    count(DISTINCT session_id) FILTER (WHERE event_type=1) AS sessions
FROM website_event JOIN website USING (website_id)
WHERE domain='melolist.com' GROUP BY 1;

\ir retention.sql
\ir retention.sql

DO $$
BEGIN
    IF EXISTS ((TABLE expected EXCEPT TABLE melolist_stats.monthly)
        UNION ALL (TABLE melolist_stats.monthly EXCEPT TABLE expected)) THEN
        RAISE EXCEPTION 'Monthly totals changed after two runs';
    END IF;
    IF (SELECT count(*) FROM website_event) <> 2
        OR NOT EXISTS (SELECT FROM website_event WHERE url_path='/other')
        OR NOT EXISTS (SELECT FROM website_event WHERE url_path='/recent')
        OR (SELECT count(*) FROM session) <> 1
        OR EXISTS (SELECT FROM session WHERE city IS NOT NULL OR distinct_id IS NOT NULL)
        OR (SELECT count(*) FROM session_data) <> 2
        OR (SELECT count(*) FROM event_data) <> 1
        OR EXISTS (SELECT FROM event_data JOIN website USING(website_id) WHERE domain='melolist.com')
        OR EXISTS (SELECT FROM session_link)
        OR EXISTS (SELECT FROM heatmap_event)
        OR EXISTS (SELECT FROM session_replay)
        OR EXISTS (SELECT FROM session_replay_saved)
        OR EXISTS (SELECT FROM revenue)
        OR EXISTS (SELECT FROM error_event)
        OR EXISTS (SELECT FROM error_issue)
        OR EXISTS (SELECT FROM error_rate_limit) THEN
        RAISE EXCEPTION 'Unexpected detail retention or cross-site deletion';
    END IF;
END $$;

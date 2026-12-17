-- Extend only the search snapshot. Existing album/artist UUIDs and the
-- application cache are never rewritten. Keep original full prefix indexes.
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('melolist.catalog_import'));
SET LOCAL maintenance_work_mem = '96MB';
SET LOCAL max_parallel_maintenance_workers = 0;
SET LOCAL max_parallel_workers_per_gather = 0;
SET LOCAL work_mem = '24MB';
SET LOCAL lock_timeout = '5s';
SELECT max(export_id)=:'snapshot' AS valid_base FROM catalog_import
WHERE status='completed' AND export_id LIKE 'hybrid-%' \gset
\if :valid_base
\else
    DO $$ BEGIN RAISE EXCEPTION 'Catalog changed during alias import'; END $$;
\endif
-- Strip common separators without an ASCII-only character class that would
-- erase names written in non-Latin scripts on a C-locale server.
CREATE OR REPLACE FUNCTION mb_catalog.fold(text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
    SELECT left(regexp_replace(lower(public.immutable_unaccent($1)),
        $re$[[:space:].,'’"/:!?&+_()‐‑–—-]+$re$, '', 'g'),128)
$$;
CREATE TEMP TABLE incoming_names (mbid uuid, label text) ON COMMIT DROP;
\copy incoming_names FROM 'names.tsv'
ANALYZE incoming_names;
CREATE TABLE IF NOT EXISTS mb_catalog.alias (
    mbid uuid NOT NULL, label text NOT NULL, k text COLLATE "C" NOT NULL, popularity int NOT NULL
);
-- Refreshes append new spellings. Keep historic aliases searchable.
SELECT count(*) AS aliases FROM incoming_names n JOIN mb_catalog.artist a USING (mbid) \gset
SELECT :aliases = :expected AS complete \gset
\if :complete
\else
    DO $$ BEGIN RAISE EXCEPTION 'Unmatched aliases'; END $$;
\endif
INSERT INTO mb_catalog.alias
SELECT n.mbid,n.label,mb_catalog.fold(n.label),a.popularity
FROM incoming_names n JOIN mb_catalog.artist a USING (mbid)
WHERE NOT EXISTS (SELECT 1 FROM mb_catalog.alias old
    WHERE old.mbid=n.mbid AND old.label=n.label);
CREATE INDEX IF NOT EXISTS alias_prefix ON mb_catalog.alias (k, popularity DESC);
CREATE INDEX IF NOT EXISTS artist_popular ON mb_catalog.artist
    ((mb_catalog.fold(name) COLLATE "C"), popularity DESC) WHERE popularity >= 40;
CREATE INDEX IF NOT EXISTS album_popular ON mb_catalog.album
    ((mb_catalog.fold(title) COLLATE "C"), editions DESC) WHERE editions >= 10;
CREATE INDEX IF NOT EXISTS alias_popular ON mb_catalog.alias (k, popularity DESC) WHERE popularity >= 40;
-- Restrict similarity indexes to avoid indexing millions of one-off releases.
CREATE INDEX IF NOT EXISTS artist_fuzzy ON mb_catalog.artist USING gin
    (mb_catalog.fold(name) gin_trgm_ops) WHERE popularity >= 3;
CREATE INDEX IF NOT EXISTS album_fuzzy ON mb_catalog.album USING gin
    (mb_catalog.fold(title) gin_trgm_ops) WHERE editions >= 2;
CREATE INDEX IF NOT EXISTS alias_fuzzy ON mb_catalog.alias USING gin
    (k gin_trgm_ops) WHERE popularity >= 10;
ANALYZE mb_catalog.alias;
ANALYZE mb_catalog.artist;
ANALYZE mb_catalog.album;
INSERT INTO catalog_import (export_id,status,finished_at,row_counts)
VALUES ('search-' || :'snapshot','completed',clock_timestamp(),jsonb_build_object('aliases',:aliases));
COMMIT;
SELECT pg_size_pretty(pg_database_size(current_database())) AS database_size;
SELECT indexrelname, pg_size_pretty(pg_relation_size(indexrelid)) AS size
FROM pg_stat_user_indexes WHERE schemaname='mb_catalog' ORDER BY indexrelname;
SELECT a.name, n.label FROM mb_catalog.alias n JOIN mb_catalog.artist a USING (mbid)
WHERE n.k='aphextwin' OR n.k='richarddjames' ORDER BY n.popularity DESC LIMIT 3;

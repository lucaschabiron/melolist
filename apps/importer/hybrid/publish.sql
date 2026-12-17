BEGIN;
SELECT pg_advisory_xact_lock(hashtext('melolist.catalog_import'));
SET LOCAL maintenance_work_mem = '96MB';
SET LOCAL max_parallel_maintenance_workers = 0;
SET LOCAL work_mem = '8MB';
\ir tables.sql
\copy mb_catalog.artist from 'artists.tsv'
\copy mb_catalog.album from 'albums.tsv'
\ir indexes.sql
SELECT count(*) AS artists FROM mb_catalog.artist \gset
SELECT count(*) AS albums FROM mb_catalog.album \gset
SELECT (:artists = :expected_artists AND :albums = :expected_albums) AS verified \gset
\if :verified
\else
    DO $$ BEGIN RAISE EXCEPTION 'Published counts do not match source'; END $$;
\endif
INSERT INTO catalog_import (export_id, status, finished_at, row_counts)
VALUES (:'snapshot', 'completed', now(), jsonb_build_object('artist', :artists, 'release_group', :albums));
COMMIT;
SELECT pg_size_pretty(pg_database_size(current_database())) AS database_size;

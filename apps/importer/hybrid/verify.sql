BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
SELECT export_id, row_counts, pg_size_pretty(pg_database_size(current_database())) AS database_size
FROM catalog_import WHERE export_id IN (:'snapshot', 'bootlegs-v2-' || :'snapshot', 'credits-' || :'snapshot') AND status='completed';
\timing on
SELECT name, country, popularity FROM mb_catalog.artist
WHERE left(immutable_unaccent(lower(name)),128) COLLATE "C" LIKE 'radiohead%'
ORDER BY left(immutable_unaccent(lower(name)),128) COLLATE "C", popularity DESC LIMIT 3;
SELECT g.title, a.name, g.issued FROM (
    SELECT * FROM mb_catalog.album
    WHERE left(immutable_unaccent(lower(title)),128) COLLATE "C" LIKE 'ok computer%'
    ORDER BY left(immutable_unaccent(lower(title)),128) COLLATE "C", editions DESC LIMIT 3
) g JOIN mb_catalog.artist a ON a.mbid = g.artist_mbid;
SELECT count(*) AS radiohead_groups FROM mb_catalog.album
WHERE artist_mbid='a74b1b7f-71a5-4011-9441-d0b5e4122711';
COMMIT;

-- Only the isolated scratch cluster sees internal MusicBrainz integer IDs.
CREATE UNLOGGED TABLE source_artist (id int, gid uuid, name text, sort_name text,
    byear text, bm text, bd text, eyear text, em text, ed text, type text, area text,
    gender text, comment text, edits text, updated text, ended text, begin_area text, end_area text);
CREATE UNLOGGED TABLE source_alias (id int, artist int, name text, locale text,
    edits text, updated text, type text, sort_name text, byear text, bm text, bd text,
    eyear text, em text, ed text, localized text, ended text);
\copy source_artist FROM 'mbdump/artist'
\copy source_alias FROM 'mbdump/artist_alias'
SET work_mem = '48MB';
-- Keep the hash join and deduplication off the container's small /dev/shm.
SET max_parallel_workers_per_gather = 0;
ANALYZE source_artist;
ANALYZE source_alias;
CREATE UNLOGGED TABLE names AS
    SELECT a.gid, left(n.name,128) AS label
    FROM source_alias n JOIN source_artist a ON a.id=n.artist
    WHERE n.name <> a.name AND n.name <> ''
    UNION
    SELECT gid,left(sort_name,128) FROM source_artist
    WHERE sort_name <> name AND sort_name <> '';
\copy names TO 'names.tsv'

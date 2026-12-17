-- Only the isolated, disposable database sees the original MusicBrainz rows.
SET work_mem = '48MB';
SET maintenance_work_mem = '128MB';
SET max_parallel_workers_per_gather = 1;
CREATE UNLOGGED TABLE ar (id int, gid uuid, name text, sort_name text,
    founded smallint, bm text, bd text, dissolved smallint, em text, ed text,
    type text, area int, gender text, comment text, edits text, updated text,
    ended text, begin_area text, end_area text);
CREATE UNLOGGED TABLE ac (credit int, pos int, artist int, name text, phrase text);
CREATE UNLOGGED TABLE iso (area int, code text);
CREATE UNLOGGED TABLE pt (id int, name text, parent text, ord text, description text, gid text);
CREATE UNLOGGED TABLE st (LIKE pt);
CREATE UNLOGGED TABLE rg (id int, gid uuid, name text, credit int, type int, comment text, edits text, updated text);
CREATE UNLOGGED TABLE sj (rg int, type int, created text);
CREATE UNLOGGED TABLE meta (id int, editions int, y int, m int, d int, rating text, votes text);
\copy ar from 'mbdump/artist'
\copy ac from 'mbdump/artist_credit_name'
\copy iso from 'mbdump/iso_3166_1'
\copy pt from 'mbdump/release_group_primary_type'
\copy st from 'mbdump/release_group_secondary_type'
\copy rg from 'mbdump/release_group'
\copy sj from 'mbdump/release_group_secondary_type_join'
\copy meta from 'mbdump/release_group_meta'
ANALYZE;
\ir tables.sql
WITH credits AS (
    SELECT credit, max(artist) FILTER (WHERE pos = 0) AS first_artist,
        trim(string_agg(name || coalesce(phrase, ''), '' ORDER BY pos)) AS label
    FROM ac GROUP BY credit
), secondary AS (
    SELECT sj.rg, array_agg(st.name ORDER BY st.name) AS types
    FROM sj JOIN st ON st.id = sj.type GROUP BY sj.rg
)
INSERT INTO mb_catalog.album
SELECT g.gid, a.gid,
    CASE WHEN m.y BETWEEN 1 AND 9999 THEN make_date(m.y, coalesce(nullif(m.m,0),1), 1)
        + (coalesce(nullif(m.d,0),1) - 1) END,
    coalesce(m.editions,0), g.name, nullif(c.label,a.name),
    CASE WHEN 'Live' = ANY(s.types) THEN 'live'
         WHEN 'Compilation' = ANY(s.types) THEN 'compilation'
         WHEN 'Soundtrack' = ANY(s.types) THEN 'soundtrack'
         WHEN 'Mixtape/Street' = ANY(s.types) THEN 'mixtape'
         WHEN p.name IN ('Album', 'EP', 'Single') THEN lower(p.name)
         ELSE 'other' END, s.types
FROM rg g JOIN credits c ON c.credit = g.credit JOIN ar a ON a.id = c.first_artist
LEFT JOIN pt p ON p.id = g.type LEFT JOIN secondary s ON s.rg = g.id
LEFT JOIN meta m ON m.id = g.id;
INSERT INTO mb_catalog.artist
SELECT a.gid, coalesce(t.total,0), a.founded, a.dissolved, a.name,
    nullif(a.sort_name,a.name), nullif(a.comment,''), country.code
FROM ar a LEFT JOIN (SELECT area,min(code) code FROM iso GROUP BY area) country USING (area)
LEFT JOIN (SELECT artist_mbid, sum(editions)::int AS total FROM mb_catalog.album GROUP BY artist_mbid) t
ON t.artist_mbid = a.gid;
DO $$
BEGIN
    IF (SELECT count(*) FROM rg) <> (SELECT count(*) FROM mb_catalog.album)
        OR (SELECT count(*) FROM ar) <> (SELECT count(*) FROM mb_catalog.artist)
    THEN RAISE EXCEPTION 'Incomplete snapshot'; END IF;
END $$;
-- Approximate production's accent-folded keys without extensions in scratch.
CREATE FUNCTION immutable_unaccent(text) RETURNS text LANGUAGE sql IMMUTABLE AS 'SELECT $1';
\ir indexes.sql
\copy mb_catalog.artist to 'artists.tsv'
\copy mb_catalog.album to 'albums.tsv'

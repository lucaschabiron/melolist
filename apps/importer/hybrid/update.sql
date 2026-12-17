BEGIN;
SELECT pg_advisory_xact_lock(hashtext('melolist.catalog_import'));
SELECT (max(export_id) = :'previous' AND max(export_id) < :'snapshot') AS current_base
FROM catalog_import WHERE status = 'completed' AND export_id LIKE 'hybrid-%' \gset
\if :current_base
\else
    DO $$ BEGIN RAISE EXCEPTION 'Stale catalog base'; END $$;
\endif
CREATE TEMP TABLE changed_artists (LIKE mb_catalog.artist INCLUDING INDEXES) ON COMMIT DROP;
CREATE TEMP TABLE changed_albums (LIKE mb_catalog.album INCLUDING INDEXES) ON COMMIT DROP;
\copy changed_artists from 'artists.tsv'
\copy changed_albums from 'albums.tsv'
ANALYZE changed_artists;
ANALYZE changed_albums;

INSERT INTO mb_catalog.artist SELECT * FROM changed_artists
ON CONFLICT (mbid) DO UPDATE SET
    popularity = excluded.popularity, founded = excluded.founded, dissolved = excluded.dissolved,
    name = excluded.name, sort_name = excluded.sort_name, comment = excluded.comment, country = excluded.country;
INSERT INTO mb_catalog.album SELECT * FROM changed_albums
ON CONFLICT (mbid) DO UPDATE SET
    artist_mbid = excluded.artist_mbid, issued = excluded.issued, editions = excluded.editions,
    title = excluded.title, credit = excluded.credit, kind = excluded.kind, secondary = excluded.secondary;

-- Reuse app IDs and cached tracklists. Create a stub only for a newly
-- credited artist on an album that has already been opened.
UPDATE artist a SET name = c.name, sort_name = coalesce(c.sort_name,c.name),
    disambiguation = c.comment, country = c.country, founded_year = c.founded,
    dissolved_year = c.dissolved
FROM changed_artists c WHERE c.mbid = a.musicbrainz_id;
INSERT INTO artist (musicbrainz_id,name,sort_name,disambiguation,country,founded_year,dissolved_year)
SELECT a.mbid,a.name,coalesce(a.sort_name,a.name),a.comment,a.country,a.founded,a.dissolved
FROM changed_albums g JOIN release_group r ON r.musicbrainz_id=g.mbid
JOIN mb_catalog.artist a ON a.mbid=g.artist_mbid
ON CONFLICT (musicbrainz_id) DO NOTHING;
UPDATE release_group r SET title = g.title, artist_id = a.id, primary_artist_credit = coalesce(g.credit,a.name),
    first_release_date = g.issued, release_type = g.kind::release_type, secondary_types = coalesce(g.secondary,'{}')
FROM changed_albums g JOIN artist a ON a.musicbrainz_id = g.artist_mbid WHERE g.mbid = r.musicbrainz_id;
UPDATE release_group r SET primary_artist_credit = c.name
FROM changed_artists c JOIN mb_catalog.album g ON g.artist_mbid=c.mbid
WHERE r.musicbrainz_id=g.mbid AND g.credit IS NULL AND r.primary_artist_credit <> c.name;

INSERT INTO catalog_import (export_id, status, finished_at, row_counts)
VALUES (:'snapshot', 'completed', clock_timestamp(), jsonb_build_object(
    'artist', :expected_artists, 'release_group', :expected_albums,
    'changed_artists', (SELECT count(*) FROM changed_artists),
    'changed_groups', (SELECT count(*) FROM changed_albums)));
COMMIT;

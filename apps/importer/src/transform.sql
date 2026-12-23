-- An incomplete subset must never remove an existing tracklist.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM mb_release_group g
        LEFT JOIN mb_artist_credit_name c ON c.artist_credit = g.artist_credit AND c.position = 0
        WHERE c.artist IS NULL
    ) THEN RAISE EXCEPTION 'Missing primary artist credit'; END IF;

    IF EXISTS (
        SELECT 1 FROM mb_release r JOIN mb_release_status s ON s.id = r.status
        LEFT JOIN mb_medium m ON m.release = r.id
        LEFT JOIN mb_track t ON t.medium = m.id
        WHERE s.name = 'Official'
        GROUP BY r.id, m.id
        HAVING m.id IS NULL OR count(t.id) FILTER (WHERE t.position > 0) IS DISTINCT FROM m.track_count
    ) THEN RAISE EXCEPTION 'Incomplete official release tracklist'; END IF;
END $$;

INSERT INTO artist AS a (musicbrainz_id, name, sort_name, disambiguation, country,
    founded_year, dissolved_year, mb_last_updated, profile_seed_status,
    discography_seed_status, last_fetched_at, discography_fetched_at)
SELECT src.gid, src.name, src.sort_name, nullif(src.comment, ''), iso.code,
    src.begin_date_year, src.end_date_year, src.last_updated, 'ready', 'ready', now(), now()
FROM mb_artist src
LEFT JOIN mb_iso_3166_1 iso ON iso.area = src.area
ON CONFLICT (musicbrainz_id) DO UPDATE SET
    name = excluded.name, sort_name = excluded.sort_name, disambiguation = excluded.disambiguation,
    country = excluded.country, founded_year = excluded.founded_year, dissolved_year = excluded.dissolved_year,
    mb_last_updated = excluded.mb_last_updated, profile_seed_status = 'ready',
    discography_seed_status = 'ready', last_fetched_at = now(), discography_fetched_at = now()
WHERE (a.name, a.sort_name, a.disambiguation, a.country, a.founded_year, a.dissolved_year,
       a.mb_last_updated, a.profile_seed_status, a.discography_seed_status)
IS DISTINCT FROM (excluded.name, excluded.sort_name, excluded.disambiguation, excluded.country,
    excluded.founded_year, excluded.dissolved_year, excluded.mb_last_updated,
    excluded.profile_seed_status, excluded.discography_seed_status);

WITH credits AS (
    SELECT artist_credit, max(artist) FILTER (WHERE position = 0) AS first_artist,
        trim(string_agg(name || coalesce(join_phrase, ''), '' ORDER BY position)) AS credit
    FROM mb_artist_credit_name GROUP BY artist_credit
), secondary AS (
    SELECT j.release_group, array_agg(t.name ORDER BY t.name) AS types
    FROM mb_release_group_secondary_type_join j
    JOIN mb_release_group_secondary_type t ON t.id = j.secondary_type
    GROUP BY j.release_group
)
INSERT INTO release_group AS rg (musicbrainz_id, artist_id, primary_artist_credit, title,
    release_type, secondary_types, first_release_date, cover_art_url, mb_last_updated,
    releases_status, last_fetched_at, releases_fetched_at)
SELECT g.gid, a.id, c.credit, g.name,
    (CASE WHEN 'Live' = ANY(s.types) THEN 'live'
          WHEN 'Compilation' = ANY(s.types) THEN 'compilation'
          WHEN p.name='Album' AND 'Soundtrack' = ANY(s.types) THEN 'soundtrack'
          WHEN 'Mixtape/Street' = ANY(s.types) THEN 'mixtape'
          WHEN p.name IN ('Album', 'EP', 'Single') THEN lower(p.name)
          ELSE 'other' END)::release_type,
    coalesce(s.types, '{}'), make_date(meta.first_release_date_year,
        coalesce(meta.first_release_date_month, 1), coalesce(meta.first_release_date_day, 1)),
    'https://coverartarchive.org/release-group/' || g.gid || '/front',
    g.last_updated, 'ready', now(), now()
FROM mb_release_group g
JOIN credits c ON c.artist_credit = g.artist_credit
JOIN mb_artist ma ON ma.id = c.first_artist
JOIN artist a ON a.musicbrainz_id = ma.gid
LEFT JOIN mb_release_group_primary_type p ON p.id = g.type
LEFT JOIN secondary s ON s.release_group = g.id
LEFT JOIN mb_release_group_meta meta ON meta.id = g.id
ON CONFLICT (musicbrainz_id) DO UPDATE SET
    artist_id = excluded.artist_id, primary_artist_credit = excluded.primary_artist_credit,
    title = excluded.title, release_type = excluded.release_type, secondary_types = excluded.secondary_types,
    first_release_date = excluded.first_release_date, mb_last_updated = excluded.mb_last_updated,
    releases_status = 'ready', last_fetched_at = now(), releases_fetched_at = now()
WHERE (rg.artist_id, rg.primary_artist_credit, rg.title, rg.release_type, rg.secondary_types,
       rg.first_release_date, rg.mb_last_updated, rg.releases_status)
IS DISTINCT FROM (excluded.artist_id, excluded.primary_artist_credit, excluded.title,
    excluded.release_type, excluded.secondary_types, excluded.first_release_date,
    excluded.mb_last_updated, excluded.releases_status) OR rg.last_fetched_at IS NULL;

DELETE FROM catalog_album_credit c USING mb_release_group g
WHERE c.group_mbid=g.gid AND NOT EXISTS (SELECT FROM shared_credit s WHERE s.group_mbid=c.group_mbid);
INSERT INTO catalog_album_credit AS c (group_mbid,artists,presenter)
SELECT group_mbid,artists,presenter FROM shared_credit
ON CONFLICT (group_mbid) DO UPDATE SET artists=excluded.artists,presenter=excluded.presenter,
    checked_at=NULL,producer_only=NULL
WHERE (c.artists,c.presenter) IS DISTINCT FROM (excluded.artists,excluded.presenter);

-- The local importer only materialises official tracklists. Preserve status
-- evidence for the groups in this subset even when they have no such edition.
DELETE FROM catalog_bootleg_group b USING mb_release_group g WHERE b.mbid = g.gid;
INSERT INTO catalog_bootleg_group (mbid, bootleg_only)
SELECT g.gid, NOT bool_or(s.name = 'Official')
FROM mb_release r JOIN mb_release_status s ON s.id = r.status
JOIN mb_release_group g ON g.id = r.release_group
GROUP BY g.gid HAVING bool_or(s.name = 'Bootleg');

DELETE FROM catalog_album_evidence c USING mb_release_group g WHERE c.mbid=g.gid;
INSERT INTO catalog_album_evidence (mbid,promotion_only,duplicate_key)
SELECT mbid,promotion_only,duplicate_key FROM evidence;

CREATE TEMP TABLE official ON COMMIT DROP AS
SELECT r.id, r.gid, r.name, r.last_updated, rg.id AS group_id
FROM mb_release r JOIN mb_release_status s ON s.id = r.status
JOIN mb_release_group g ON g.id = r.release_group
JOIN release_group rg ON rg.musicbrainz_id = g.gid
WHERE s.name = 'Official';

WITH dates AS (
    SELECT DISTINCT ON (rc.release) rc.release, iso.code,
        make_date(date_year, coalesce(date_month, 1), coalesce(date_day, 1)) AS issued
    FROM mb_release_country rc LEFT JOIN mb_iso_3166_1 iso ON iso.area = rc.country
    ORDER BY rc.release, issued, iso.code
)
INSERT INTO release AS r (musicbrainz_id, release_group_id, title, status, release_date,
    country, mb_last_updated, last_fetched_at)
SELECT o.gid, o.group_id, o.name, 'official', d.issued, d.code, o.last_updated, now()
FROM official o LEFT JOIN dates d ON d.release = o.id
ON CONFLICT (musicbrainz_id) DO UPDATE SET
    release_group_id = excluded.release_group_id, title = excluded.title, status = excluded.status,
    release_date = excluded.release_date, country = excluded.country,
    mb_last_updated = excluded.mb_last_updated, last_fetched_at = now()
WHERE (r.release_group_id, r.title, r.status, r.release_date, r.country, r.mb_last_updated)
IS DISTINCT FROM (excluded.release_group_id, excluded.title, excluded.status,
    excluded.release_date, excluded.country, excluded.mb_last_updated);

-- Compare both directions, including empty media. Preserve IDs on unchanged editions.
CREATE TEMP TABLE incoming ON COMMIT DROP AS
SELECT r.id AS release_id, m.position AS disc, f.name AS format, nullif(m.name, '') AS medium_title,
    m.track_count, t.gid, rec.gid AS recording, t.position, t.number, t.name, t.length
FROM official o JOIN release r ON r.musicbrainz_id = o.gid
JOIN mb_medium m ON m.release = o.id
LEFT JOIN mb_medium_format f ON f.id = m.format
LEFT JOIN mb_track t ON t.medium = m.id
LEFT JOIN mb_recording rec ON rec.id = t.recording;

CREATE TEMP TABLE changed ON COMMIT DROP AS
WITH existing AS (
    SELECT m.release_id, m.position, m.format, m.title, m.track_count,
        t.musicbrainz_id, t.recording_mbid, t.position, t.number, t.title, t.length_ms
    FROM official o JOIN release r ON r.musicbrainz_id = o.gid
    JOIN release_medium m ON m.release_id = r.id
    LEFT JOIN release_track t ON t.medium_id = m.id
)
SELECT DISTINCT release_id FROM (
    (TABLE incoming EXCEPT ALL TABLE existing)
    UNION ALL
    (TABLE existing EXCEPT ALL TABLE incoming)
) delta;

DELETE FROM release_medium m USING changed c WHERE m.release_id = c.release_id;
INSERT INTO release_medium (release_id, position, format, title, track_count)
SELECT DISTINCT release_id, disc, format, medium_title, track_count FROM incoming JOIN changed USING (release_id);
INSERT INTO release_track (medium_id, musicbrainz_id, recording_mbid, position, number, title, length_ms)
SELECT m.id, i.gid, i.recording, i.position, i.number, i.name, i.length
FROM incoming i JOIN changed USING (release_id)
JOIN release_medium m ON m.release_id = i.release_id AND m.position = i.disc
WHERE i.gid IS NOT NULL;

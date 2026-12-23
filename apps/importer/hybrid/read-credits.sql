BEGIN;
SET LOCAL work_mem='48MB';
SET LOCAL max_parallel_workers_per_gather=0;
CREATE TEMP TABLE mb_artist(id int, gid uuid NOT NULL);
CREATE TEMP TABLE mb_artist_credit_name(artist_credit int NOT NULL, position int NOT NULL, artist int NOT NULL, join_phrase text);
CREATE TEMP TABLE mb_release_group(id int,gid uuid NOT NULL,name text,artist_credit int,type int);
CREATE TEMP TABLE mb_release_group_primary_type(id int,name text);
CREATE TEMP TABLE previous_credit(group_mbid uuid,artists uuid[],presenter uuid);
\copy mb_artist FROM PROGRAM 'cut -f 1,2 mbdump/artist'
\copy mb_artist_credit_name FROM PROGRAM 'cut -f 1,2,3,5 mbdump/artist_credit_name'
\copy mb_release_group FROM PROGRAM 'cut -f 1-5 mbdump/release_group'
\copy mb_release_group_primary_type FROM PROGRAM 'cut -f 1,2 mbdump/release_group_primary_type'
\copy previous_credit FROM 'previous-credits.tsv'
CREATE TEMP TABLE mb_release_status(id int PRIMARY KEY,name text);
CREATE TEMP TABLE mb_release(id int,release_group int,status int,barcode text);
CREATE TEMP TABLE previous_evidence(mbid uuid PRIMARY KEY,promotion_only boolean,duplicate_key uuid);
CREATE TEMP TABLE soundtracks(mbid uuid PRIMARY KEY);
\copy mb_release_status FROM PROGRAM 'cut -f 1,2 mbdump/release_status'
\copy mb_release FROM PROGRAM 'cut -f 1,5,6,10 mbdump/release'
\copy previous_evidence FROM 'previous-evidence.tsv'
\copy soundtracks FROM 'soundtracks.tsv'
ANALYZE previous_evidence;
ANALYZE soundtracks;
ANALYZE mb_release;
ANALYZE mb_artist;
ANALYZE mb_artist_credit_name;
ANALYZE mb_release_group;
ANALYZE previous_credit;
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM mb_release_group)
       OR NOT EXISTS (SELECT FROM mb_release)
       OR NOT EXISTS (SELECT FROM mb_release_status WHERE name='Official')
       OR NOT EXISTS (SELECT FROM mb_release_status WHERE name='Promotion')
       OR EXISTS (SELECT FROM mb_release r LEFT JOIN mb_release_status s ON s.id=r.status
           WHERE r.status IS NOT NULL AND s.id IS NULL)
       OR NOT EXISTS (SELECT FROM mb_release_group_primary_type WHERE name IN ('Album','EP'))
       OR EXISTS (SELECT FROM mb_release_group g LEFT JOIN mb_release_group_primary_type t ON t.id=g.type
           WHERE g.type IS NOT NULL AND t.id IS NULL)
       OR EXISTS (SELECT FROM mb_release_group g LEFT JOIN mb_artist_credit_name c
           ON c.artist_credit=g.artist_credit AND c.position=0 WHERE c.artist IS NULL)
       OR EXISTS (SELECT FROM mb_artist_credit_name c LEFT JOIN mb_artist a ON a.id=c.artist WHERE a.id IS NULL)
    THEN RAISE EXCEPTION 'Incomplete album credits'; END IF;
END $$;
\ir shared-credits.sql
\ir pressings.sql
CREATE TEMP TABLE mb_medium(id int,release int,position int,track_count int);
CREATE TEMP TABLE mb_track(medium int,position int,name text,length int);
\copy (SELECT edition FROM pressing) TO 'editions.tsv'
\copy mb_medium FROM PROGRAM 'bash "$CREDIT_SCRIPTS/pressing-rows.sh" medium'
\copy (SELECT id FROM mb_medium) TO 'media.tsv'
\copy mb_track FROM PROGRAM 'bash "$CREDIT_SCRIPTS/pressing-rows.sh" track'
ANALYZE mb_medium;
ANALYZE mb_track;
-- An official edition can be missing a medium or a complete tracklist.
-- The archive and COPY commands must still succeed. Only reject its pair.
CREATE TEMP TABLE incomplete_pressings ON COMMIT DROP AS
SELECT p.duplicate_key,p.edition,m.id AS medium
FROM pressing p LEFT JOIN mb_medium m ON m.release=p.edition
LEFT JOIN mb_track t ON t.medium=m.id
GROUP BY p.duplicate_key,p.edition,m.id,m.track_count
HAVING m.id IS NULL OR count(t.position) FILTER (WHERE t.position>0) IS DISTINCT FROM m.track_count;
DO $$ BEGIN
    RAISE NOTICE 'Candidate pairs: %, excluded: % (missing media: %, incomplete media: %)',
        (SELECT count(*)/2 FROM pressing),
        (SELECT count(DISTINCT duplicate_key) FROM incomplete_pressings),
        (SELECT count(*) FROM incomplete_pressings WHERE medium IS NULL),
        (SELECT count(medium) FROM incomplete_pressings);
END $$;
DELETE FROM pressing WHERE duplicate_key IN (SELECT duplicate_key FROM incomplete_pressings);
\ir duplicates.sql

-- Compare sparse rows and leave groups missing from this export alone.
-- On an installed export, repair only incorrectly typed soundtrack rows.
ANALYZE shared_credit;
ANALYZE evidence;
CREATE TEMP TABLE changes AS
WITH fixes AS (
    SELECT g.gid,CASE WHEN t.name IN ('Single','EP') THEN lower(t.name) ELSE 'other' END AS kind
    FROM mb_release_group g JOIN soundtracks s ON s.mbid=g.gid
    LEFT JOIN mb_release_group_primary_type t ON t.id=g.type
    WHERE t.name IS DISTINCT FROM 'Album'
), changed AS (
    SELECT group_mbid FROM shared_credit s FULL JOIN previous_credit p USING(group_mbid)
    WHERE (p.artists,p.presenter) IS DISTINCT FROM (s.artists,s.presenter)
    UNION SELECT mbid FROM evidence e FULL JOIN previous_evidence v USING(mbid)
    WHERE (e.promotion_only,e.duplicate_key) IS DISTINCT FROM (v.promotion_only,v.duplicate_key)
    UNION SELECT gid FROM fixes
)
SELECT g.gid,s.artists,s.presenter,e.promotion_only,e.duplicate_key,f.kind
FROM changed c JOIN mb_release_group g ON g.gid=c.group_mbid
LEFT JOIN shared_credit s ON s.group_mbid=g.gid
LEFT JOIN evidence e ON e.mbid=g.gid LEFT JOIN fixes f ON f.gid=g.gid;
\copy changes TO 'credits.tsv'
SELECT count(*) FROM changes;
COMMIT;

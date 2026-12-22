-- The snapshot can be upgraded independently of the catalog and alias jobs.
-- Keep MusicBrainz integer IDs and per-edition rows in disposable storage.
SET work_mem = '48MB';
SET max_parallel_workers_per_gather = 0;
CREATE TEMP TABLE source_groups (id int, mbid uuid);
CREATE TEMP TABLE edition (group_id int, status int);
CREATE TEMP TABLE status_name (id int PRIMARY KEY, name text NOT NULL);
CREATE TEMP TABLE previous (mbid uuid PRIMARY KEY, bootleg_only boolean NOT NULL);
\copy source_groups FROM PROGRAM 'cut -f 1,2 mbdump/release_group'
\copy edition FROM PROGRAM 'cut -f 5,6 mbdump/release'
\copy status_name FROM PROGRAM 'cut -f 1,2 mbdump/release_status'
\copy previous FROM 'previous-bootlegs.tsv'
ANALYZE source_groups;
ANALYZE edition;
ANALYZE previous;
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM status_name WHERE name = 'Bootleg')
       OR NOT EXISTS (SELECT FROM status_name WHERE name = 'Official')
       OR NOT EXISTS (SELECT FROM source_groups)
       OR NOT EXISTS (SELECT FROM edition)
       OR EXISTS (SELECT FROM edition e LEFT JOIN status_name s ON s.id=e.status
                  WHERE e.status IS NOT NULL AND s.id IS NULL)
    THEN RAISE EXCEPTION 'Incomplete edition statuses'; END IF;
END $$;

-- Clear a marker when a group no longer has a known bootleg, even if it
-- lost its last status. Leave IDs missing from the export untouched.
CREATE TEMP TABLE changes AS
WITH classifications AS (
    SELECT e.group_id, CASE WHEN bool_or(s.name = 'Bootleg')
        THEN NOT bool_or(s.name = 'Official') END AS bootleg_only
    FROM edition e JOIN status_name s ON s.id=e.status
    GROUP BY e.group_id
)
SELECT g.mbid,c.bootleg_only
FROM source_groups g LEFT JOIN classifications c ON c.group_id=g.id
LEFT JOIN previous p ON p.mbid=g.mbid
WHERE c.bootleg_only IS DISTINCT FROM p.bootleg_only;
\copy changes TO 'bootlegs.tsv'
SELECT count(*) FROM changes;

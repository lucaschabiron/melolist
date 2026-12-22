BEGIN;
SELECT pg_advisory_xact_lock(hashtext('melolist.catalog_import'));
SELECT coalesce(max(export_id)=:'snapshot',false) AS valid_base FROM catalog_import
WHERE status='completed' AND export_id LIKE 'hybrid-%' \gset
\if :valid_base
\else
    DO $$ BEGIN RAISE EXCEPTION 'Stale bootleg snapshot'; END $$;
\endif
CREATE TEMP TABLE changed_bootlegs (mbid uuid PRIMARY KEY, bootleg_only boolean) ON COMMIT DROP;
\copy changed_bootlegs FROM 'bootlegs.tsv'
SELECT count(*) = :expected AS verified FROM changed_bootlegs \gset
\if :verified
\else
    DO $$ BEGIN RAISE EXCEPTION 'Bootleg delta count mismatch'; END $$;
\endif
DO $$
BEGIN
    IF EXISTS (SELECT FROM changed_bootlegs b LEFT JOIN mb_catalog.album g USING (mbid)
               WHERE g.mbid IS NULL)
    THEN RAISE EXCEPTION 'Unknown release group in bootleg delta'; END IF;
END $$;
DELETE FROM catalog_bootleg_group b USING changed_bootlegs c
WHERE b.mbid=c.mbid AND c.bootleg_only IS NULL;
INSERT INTO catalog_bootleg_group (mbid,bootleg_only)
SELECT mbid,bootleg_only FROM changed_bootlegs WHERE bootleg_only IS NOT NULL
ON CONFLICT (mbid) DO UPDATE SET bootleg_only=excluded.bootleg_only;
INSERT INTO catalog_import (export_id, status, finished_at, row_counts)
VALUES ('bootlegs-v2-' || :'snapshot','completed',clock_timestamp(),
        jsonb_build_object('changed_groups',:expected,
            'bootleg_only',(SELECT count(*) FROM catalog_bootleg_group WHERE bootleg_only)));
COMMIT;

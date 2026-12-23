BEGIN;
SELECT pg_advisory_xact_lock(hashtext('melolist.catalog_import'));
SELECT coalesce(max(export_id)=:'snapshot',false) AS valid_base FROM catalog_import
WHERE status='completed' AND export_id LIKE 'hybrid-%' \gset
\if :valid_base
\else
    DO $$ BEGIN RAISE EXCEPTION 'Stale credit snapshot'; END $$;
\endif
CREATE TEMP TABLE credit_delta(group_mbid uuid PRIMARY KEY,artists uuid[],presenter uuid,
    promotion_only boolean,duplicate_key uuid,kind text CHECK(kind IN ('single','ep','other')))
    ON COMMIT DROP;
\copy credit_delta FROM 'credits.tsv'
ANALYZE credit_delta;
SELECT count(*)=:expected AS verified FROM credit_delta \gset
\if :verified
\else
    DO $$ BEGIN RAISE EXCEPTION 'Credit delta count mismatch'; END $$;
\endif
DO $$ BEGIN
    IF EXISTS (SELECT FROM credit_delta d LEFT JOIN mb_catalog.album g ON g.mbid=d.group_mbid
        LEFT JOIN LATERAL unnest(d.artists) u(mbid) ON true
        LEFT JOIN mb_catalog.artist a ON a.mbid=u.mbid
        WHERE g.mbid IS NULL OR (d.artists IS NOT NULL AND
          (a.mbid IS NULL OR cardinality(d.artists)<2 OR d.artists[1]<>g.artist_mbid)))
    THEN RAISE EXCEPTION 'Unknown artist or album in credits'; END IF;
END $$;
DELETE FROM catalog_album_credit c USING credit_delta d
WHERE d.artists IS NULL AND c.group_mbid=d.group_mbid;
-- Check widely distributed artists first, including groups not yet cached.
INSERT INTO catalog_album_credit AS c(group_mbid,artists,presenter,priority)
SELECT d.group_mbid,d.artists,d.presenter,max(a.popularity)
FROM credit_delta d CROSS JOIN LATERAL unnest(d.artists) u(mbid)
JOIN mb_catalog.artist a ON a.mbid=u.mbid GROUP BY d.group_mbid
ON CONFLICT (group_mbid) DO UPDATE SET artists=excluded.artists,presenter=excluded.presenter,
    priority=excluded.priority,checked_at=NULL,producer_only=NULL
WHERE (c.artists,c.presenter) IS DISTINCT FROM (excluded.artists,excluded.presenter);
DELETE FROM catalog_album_evidence e USING credit_delta d
WHERE e.mbid=d.group_mbid AND d.promotion_only IS NULL AND d.duplicate_key IS NULL;
INSERT INTO catalog_album_evidence(mbid,promotion_only,duplicate_key)
SELECT group_mbid,promotion_only,duplicate_key FROM credit_delta
WHERE promotion_only IS NOT NULL OR duplicate_key IS NOT NULL
ON CONFLICT(mbid) DO UPDATE SET promotion_only=excluded.promotion_only,duplicate_key=excluded.duplicate_key;
UPDATE mb_catalog.album a SET kind=d.kind FROM credit_delta d
WHERE a.mbid=d.group_mbid AND a.kind='soundtrack' AND d.kind IS NOT NULL;
UPDATE release_group g SET release_type=d.kind::release_type FROM credit_delta d
WHERE g.musicbrainz_id=d.group_mbid AND g.release_type='soundtrack' AND d.kind IS NOT NULL;
INSERT INTO catalog_import(export_id,status,finished_at,row_counts)
VALUES ('credits-' || :'snapshot','completed',clock_timestamp(),
    jsonb_build_object('changes',:expected,'soundtracks',(SELECT count(kind) FROM credit_delta),
        'promotions',(SELECT count(*) FROM catalog_album_evidence WHERE promotion_only),
        'duplicates',(SELECT count(duplicate_key) FROM catalog_album_evidence),'shared',(SELECT count(*) FROM catalog_album_credit)));
COMMIT;

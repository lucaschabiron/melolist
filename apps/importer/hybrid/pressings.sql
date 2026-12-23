-- The two importers supply the same staging columns. Narrow the set
-- before reading media or tracks from the large dump.
CREATE TEMP TABLE evidence ON COMMIT DROP AS
SELECT g.gid AS mbid, bool_and(s.name IS NOT DISTINCT FROM 'Promotion') AS promotion_only,
    NULL::uuid AS duplicate_key
FROM mb_release r JOIN mb_release_group g ON g.id=r.release_group
LEFT JOIN mb_release_status s ON s.id=r.status
GROUP BY g.gid HAVING bool_or(s.name='Promotion');
ALTER TABLE evidence ADD PRIMARY KEY(mbid);

CREATE TEMP TABLE pressing ON COMMIT DROP AS
WITH singles AS (
    SELECT release_group,min(r.id) AS edition,min(r.barcode) AS barcode
    FROM mb_release r JOIN mb_release_status s ON s.id=r.status
    WHERE s.name='Official' GROUP BY release_group HAVING count(*)=1
), candidates AS (
    SELECT g.gid,r.edition,r.barcode, a.artist,lower(trim(g.name)) AS title
    FROM singles r JOIN mb_release_group g ON g.id=r.release_group
    JOIN mb_release_group_primary_type p ON p.id=g.type AND p.name='Album'
    JOIN mb_artist_credit_name a ON a.artist_credit=g.artist_credit AND a.position=0
    WHERE r.barcode ~ '^[0-9]{12,14}$' AND r.barcode !~ '^0+$'
), pairs AS (
    SELECT *,count(*) OVER same AS copies,min(gid::text) OVER same AS display_key
    FROM candidates WINDOW same AS (PARTITION BY artist,title,barcode)
)
SELECT gid,edition,display_key::uuid AS duplicate_key FROM pairs
WHERE copies=2 AND (SELECT sum(substr(barcode,n,1)::int *
    CASE WHEN (length(barcode)-n)%2=0 THEN 1 ELSE 3 END)
    FROM generate_series(1,length(barcode)) n)%10=0;
ANALYZE pressing;

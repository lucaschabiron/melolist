-- Follow the structured credit up to the first guest, never the display
-- string. Keep the same connectors as worker/src/album-credits.ts.
CREATE TEMP TABLE shared_credit ON COMMIT DROP AS
WITH eligible AS (
    SELECT g.gid,g.artist_credit FROM mb_release_group g
    JOIN mb_release_group_primary_type p ON p.id=g.type
    WHERE p.name IN ('Album','EP')
), candidates AS (
    SELECT artist_credit, lower(trim(join_phrase)) IN ('presents','pres.') AS presented
    FROM mb_artist_credit_name
    WHERE artist_credit IN (SELECT artist_credit FROM eligible)
      AND position=0 AND lower(trim(join_phrase)) IN ('&','and','x','+',',',', &',', and','presents','pres.')
), ordered AS (
    SELECT artist_credit, position, artist, presented,
        bool_and(position=0 OR coalesce(lower(trim(join_phrase)), '') IN ('&','and','x','+',',',', &',', and'))
            OVER (PARTITION BY artist_credit ORDER BY position ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS joint
    FROM mb_artist_credit_name JOIN candidates USING (artist_credit)
), credits AS (
    SELECT artist_credit, array_agg(a.gid ORDER BY position) AS artists, presented
    FROM ordered c JOIN mb_artist a ON a.id=c.artist
    WHERE position=0 OR joint
    GROUP BY artist_credit, presented HAVING count(DISTINCT artist)>1
)
SELECT g.gid AS group_mbid, c.artists, CASE WHEN c.presented THEN c.artists[1] END AS presenter
FROM credits c JOIN eligible g ON g.artist_credit=c.artist_credit;

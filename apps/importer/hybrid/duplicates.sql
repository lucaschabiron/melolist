-- Require two complete official tracklists, equal disc/track positions
-- and titles, and at most a millisecond of duration rounding per track.
-- Do not compare recording IDs or rewrite a user's edition, track or rating.
WITH tracks AS (
    SELECT p.duplicate_key,p.gid,m.position AS disc,m.track_count,t.position,
        lower(trim(t.name)) AS title,t.length
    FROM pressing p JOIN mb_medium m ON m.release=p.edition
    LEFT JOIN mb_track t ON t.medium=m.id
), complete AS (
    SELECT duplicate_key,gid,disc FROM tracks GROUP BY duplicate_key,gid,disc
    HAVING min(track_count)>0 AND count(position)=min(track_count)
), matches AS (
    SELECT t.duplicate_key,t.disc,t.position,
        count(DISTINCT t.gid)=2 AND count(c.gid)=2 AND count(*)=2
        AND count(t.title)=2 AND min(t.title)<>'' AND min(t.title)=max(t.title)
        AND count(t.length)=2 AND min(t.length)>0 AND max(t.length)-min(t.length)<=1 AS matches
    FROM tracks t LEFT JOIN complete c USING(duplicate_key,gid,disc)
    GROUP BY t.duplicate_key,t.disc,t.position
)
INSERT INTO evidence(mbid,duplicate_key)
SELECT gid,duplicate_key FROM pressing WHERE duplicate_key IN (
    SELECT duplicate_key FROM matches GROUP BY duplicate_key HAVING bool_and(matches) AND count(*)>=2
)
ON CONFLICT(mbid) DO UPDATE SET duplicate_key=excluded.duplicate_key;

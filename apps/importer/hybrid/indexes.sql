ALTER TABLE mb_catalog.artist ADD PRIMARY KEY (mbid);
ALTER TABLE mb_catalog.album ADD PRIMARY KEY (mbid);
CREATE INDEX discography ON mb_catalog.album (artist_mbid);
CREATE INDEX artist_prefix ON mb_catalog.artist ((left(immutable_unaccent(lower(name)),128) COLLATE "C"), popularity DESC);
CREATE INDEX album_prefix ON mb_catalog.album ((left(immutable_unaccent(lower(title)),128) COLLATE "C"), editions DESC);
ANALYZE mb_catalog.artist;
ANALYZE mb_catalog.album;

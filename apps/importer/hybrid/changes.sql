-- Compare in disposable storage. Keep missing IDs until MB redirects and
-- removals can be reconciled with library references.
SET work_mem = '48MB';
CREATE UNLOGGED TABLE previous_artists (LIKE mb_catalog.artist);
CREATE UNLOGGED TABLE previous_albums (LIKE mb_catalog.album);
\copy previous_artists from 'previous-artists.tsv'
\copy previous_albums from 'previous-albums.tsv'
\copy (TABLE mb_catalog.artist EXCEPT TABLE previous_artists) to 'artists.tsv'
\copy (TABLE mb_catalog.album EXCEPT TABLE previous_albums) to 'albums.tsv'

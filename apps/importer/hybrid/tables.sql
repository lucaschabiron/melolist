CREATE SCHEMA mb_catalog;
CREATE TABLE mb_catalog.artist (
    mbid uuid NOT NULL, popularity int NOT NULL,
    founded smallint, dissolved smallint,
    name text NOT NULL, sort_name text, comment text, country text
);
CREATE TABLE mb_catalog.album (
    mbid uuid NOT NULL, artist_mbid uuid NOT NULL,
    issued date, editions int NOT NULL, title text NOT NULL,
    credit text, kind text NOT NULL, secondary text[]
);

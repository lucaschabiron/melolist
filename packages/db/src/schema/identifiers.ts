import { sql } from "drizzle-orm";
import {
    check,
    pgTable,
    uuid,
    text,
    index,
    primaryKey,
} from "drizzle-orm/pg-core";
import { artist } from "./artists";
import { releaseGroup } from "./release-groups";
import { release } from "./releases";
import { recording, song } from "./recordings";

// External identifiers belong to one provider namespace. Multiple providers
// and multiple aliases can refer to the same permanent catalog entity.
export const catalogIdentifier = pgTable(
    "catalog_identifier",
    {
        provider: text("provider").notNull(),
        kind: text("kind").notNull(),
        externalId: text("external_id").notNull(),
        artistId: uuid("artist_id").references(() => artist.id, {
            onDelete: "cascade",
        }),
        albumId: uuid("album_id").references(() => releaseGroup.id, {
            onDelete: "cascade",
        }),
        editionId: uuid("edition_id").references(() => release.id, {
            onDelete: "cascade",
        }),
        recordingId: uuid("recording_id").references(() => recording.id, {
            onDelete: "cascade",
        }),
        songId: uuid("song_id").references(() => song.id, {
            onDelete: "cascade",
        }),
    },
    (t) => [
        primaryKey({ columns: [t.provider, t.kind, t.externalId] }),
        check(
            "catalog_identifier_target",
            sql`num_nonnulls(artist_id, album_id, edition_id, recording_id, song_id) = 1 AND
      CASE kind WHEN 'artist' THEN artist_id IS NOT NULL WHEN 'album' THEN album_id IS NOT NULL
       WHEN 'edition' THEN edition_id IS NOT NULL WHEN 'song' THEN song_id IS NOT NULL
       WHEN 'recording' THEN recording_id IS NOT NULL WHEN 'track' THEN recording_id IS NOT NULL ELSE false END`,
        ),
        index("identifier_artist_idx")
            .on(t.artistId)
            .where(sql`artist_id IS NOT NULL`),
        index("identifier_album_idx")
            .on(t.albumId)
            .where(sql`album_id IS NOT NULL`),
        index("identifier_edition_idx")
            .on(t.editionId)
            .where(sql`edition_id IS NOT NULL`),
        index("identifier_recording_idx")
            .on(t.recordingId)
            .where(sql`recording_id IS NOT NULL`),
        index("identifier_song_idx")
            .on(t.songId)
            .where(sql`song_id IS NOT NULL`),
    ],
);

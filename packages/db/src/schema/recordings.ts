import { sql } from "drizzle-orm";
import { date, pgTable, uuid, text, integer, index } from "drizzle-orm/pg-core";

// A composition can have several performances. Only attach a work when
// there is evidence for it, never infer identity from a normalized title.
export const song = pgTable("song", {
    id: uuid("id").defaultRandom().primaryKey(),
    title: text("title").notNull(),
});

export const recording = pgTable(
    "recording",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        songId: uuid("song_id").references(() => song.id),
        title: text("title"),
        lengthMs: integer("length_ms"),
    },
    (t) => [index("recording_song_idx").on(t.songId)],
);

// An album association from public listening charts, before the first
// complete pressing arrives. Never invent disc or track positions.
export const chartRecording = pgTable(
    "chart_recording",
    {
        recordingId: uuid("recording_id")
            .primaryKey()
            .references(() => recording.id, { onDelete: "cascade" }),
        albumMbid: uuid("album_mbid").notNull(),
        artistMbid: uuid("artist_mbid").notNull(),
        artist: text("artist").notNull(),
        album: text("album").notNull(),
        title: text("title").notNull(),
        issued: date("issued"),
    },
    (t) => [
        index("chart_recording_title_trgm_idx").using(
            "gin",
            sql`immutable_unaccent(lower(${t.title})) gin_trgm_ops`,
        ),
        index("chart_recording_artist_idx").on(t.artistMbid),
    ],
);

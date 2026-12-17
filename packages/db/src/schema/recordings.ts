import { pgTable, uuid, text, integer, index } from "drizzle-orm/pg-core";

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

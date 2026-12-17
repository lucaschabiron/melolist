import {
    pgTable,
    text,
    integer,
    uuid,
    timestamp,
    jsonb,
    index,
} from "drizzle-orm/pg-core";
import { user } from "./auth";

const owner = () =>
    text("user_id")
        .notNull()
        .references(() => user.id, { onDelete: "cascade" });
const time = (name: string) => timestamp(name, { withTimezone: true });

export const importToken = pgTable("import_token", {
    userId: owner().primaryKey(),
    digest: text("digest").notNull().unique(),
    expiresAt: time("expires_at").notNull(),
});

export type ImportedAlbum = {
    artist: string;
    title: string;
    year?: number;
    rating: number | null;
    heard: boolean;
};
export const albumImport = pgTable(
    "album_import",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        userId: owner(),
        source: text("source").notNull(),
        rows: jsonb("rows").$type<ImportedAlbum[]>().notNull(),
        count: integer("count").notNull(),
        imported: integer("imported"),
        createdAt: time("created_at").notNull().defaultNow(),
        expiresAt: time("expires_at").notNull(),
    },
    (t) => [
        index("album_import_owner_idx").on(t.userId, t.createdAt),
        index("album_import_expiry_idx").on(t.expiresAt),
    ],
);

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

// Restricted OAuth grants. Codes and credentials are only stored as digests.
export const importGrant = pgTable(
    "import_grant",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        userId: owner(),
        client: text("client").notNull(),
        callback: text("callback").notNull(),
        resource: text("resource").notNull(),
        challenge: text("challenge").notNull(),
        code: text("code").notNull().unique(),
        access: text("access").unique(),
        accessUntil: time("access_until"),
        refresh: text("refresh").unique(),
        expiresAt: time("expires_at").notNull(),
    },
    (t) => [
        index("import_grant_owner_idx").on(t.userId),
        index("import_grant_expiry_idx").on(t.expiresAt),
    ],
);

export const usedRefresh = pgTable(
    "import_used_refresh",
    {
        digest: text("digest").primaryKey(),
        grantId: uuid("grant_id")
            .notNull()
            .references(() => importGrant.id, { onDelete: "cascade" }),
    },
    (t) => [index("import_used_grant_idx").on(t.grantId)],
);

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

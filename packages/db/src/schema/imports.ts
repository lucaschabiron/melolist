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

// Registrations describe a client. Only the user can create a grant.
export const importClient = pgTable("import_client", {
    id: text("id").primaryKey(),
    name: text("name"),
    callbacks: text("callbacks").array().notNull(),
    method: text("method").notNull(),
    secretHash: text("secret_hash"),
    createdAt: time("created_at").defaultNow().notNull(),
});

// Restricted OAuth grants. Codes and credentials are only stored as digests.
export const importGrant = pgTable(
    "import_grant",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        userId: owner(),
        client: text("client").notNull(),
        clientName: text("client_name"),
        connectedAt: time("connected_at"),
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
        index("import_grant_client_idx").on(t.client),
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
        grantId: uuid("grant_id").references(() => importGrant.id, {
            onDelete: "set null",
        }),
        revision: integer("revision").default(0).notNull(),
        choices: jsonb("choices")
            .$type<Record<string, string | null>>()
            .default({})
            .notNull(),
        source: text("source").notNull(),
        rows: jsonb("rows").$type<ImportedAlbum[]>().notNull(),
        count: integer("count").notNull(),
        imported: integer("imported"),
        albumIds: uuid("album_ids").array().notNull().default([]),
        skipSummary: jsonb("skip_summary").$type<Record<string, number>>(),
        createdAt: time("created_at").notNull().defaultNow(),
        expiresAt: time("expires_at").notNull(),
    },
    (t) => [
        index("album_import_owner_idx").on(t.userId, t.createdAt),
        index("album_import_expiry_idx").on(t.expiresAt),
    ],
);

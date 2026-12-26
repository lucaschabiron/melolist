import {
    boolean,
    index,
    integer,
    real,
    primaryKey,
    jsonb,
    pgTable,
    text,
    timestamp,
    uuid,
} from "drizzle-orm/pg-core";

export function catalogColumns() {
    return {
        mergedIntoId: uuid("merged_into_id"),
        removedAt: timestamp("removed_at", { withTimezone: true }),
        mbLastUpdated: timestamp("mb_last_updated", { withTimezone: true }),
    };
}

export const catalogImport = pgTable("catalog_import", {
    id: uuid("id").defaultRandom().primaryKey(),
    exportId: text("export_id").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true })
        .defaultNow()
        .notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    status: text("status", {
        enum: ["running", "completed", "failed"],
    }).notNull(),
    rowCounts: jsonb("row_counts").$type<Record<string, number>>(),
});

// Only multi-artist groups. Keep the ordered credit and role evidence
// together so a replacement credit invalidates its old classification.
export const catalogAlbumCredit = pgTable(
    "catalog_album_credit",
    {
        groupMbid: uuid("group_mbid").primaryKey(),
        artists: uuid("artists").array().notNull(),
        presenter: uuid("presenter"),
        producerOnly: uuid("producer_only").array(),
        checkedAt: timestamp("checked_at", { withTimezone: true }),
        priority: integer("priority").notNull().default(0),
    },
    (t) => [
        index("album_credit_artist_idx").using("gin", t.artists),
        index("album_credit_refresh_idx").on(
            t.checkedAt.asc().nullsFirst(),
            t.priority.desc(),
            t.groupMbid,
        ),
    ],
);

// Sparse evidence for groups with promotional editions or proven duplicate
// pressings. A display key never replaces a library or recording ID.
export const catalogAlbumEvidence = pgTable("catalog_album_evidence", {
    mbid: uuid("mbid").primaryKey(),
    promotionOnly: boolean("promotion_only"),
    duplicateKey: uuid("duplicate_key"),
});

// Only groups with at least one bootleg edition in the source export.
// bootleg_only means no Official edition, even if a promo or cancellation exists.
export const catalogBootlegGroup = pgTable("catalog_bootleg_group", {
    mbid: uuid("mbid").primaryKey(),
    bootlegOnly: boolean("bootleg_only").notNull(),
});

// Provider statistics can arrive before an album is materialised locally.
export const catalogAudience = pgTable(
    "catalog_audience",
    {
        kind: text("kind", { enum: ["album", "recording"] }).notNull(),
        mbid: uuid("mbid").notNull(),
        listeners: integer("listeners").notNull(),
        score: real("score").notNull(),
        measuredAt: timestamp("measured_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
        attemptedAt: timestamp("attempted_at", { withTimezone: true }),
    },
    (t) => [primaryKey({ columns: [t.kind, t.mbid] })],
);

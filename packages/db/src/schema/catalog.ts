import { jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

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

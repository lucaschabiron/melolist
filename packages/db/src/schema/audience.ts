import {
    index,
    pgTable,
    primaryKey,
    smallint,
    text,
    timestamp,
    uuid,
} from "drizzle-orm/pg-core";

// Ephemeral document journeys. No account or authentication session linkage.
export const audienceStep = pgTable(
    "audience_step",
    {
        visit: uuid("visit").notNull(),
        position: smallint("position").notNull(),
        received: timestamp("received", { withTimezone: true })
            .defaultNow()
            .notNull(),
        step: text("step").notNull(),
        item: uuid("item"),
        tag: text("tag").notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.visit, t.position] }),
        index("audience_step_received_idx").on(t.received),
    ],
);

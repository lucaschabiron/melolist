import {
    pgTable,
    text,
    integer,
    primaryKey,
    foreignKey,
    check,
    uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { user } from "./auth";

const scope = () => ({
    userId: text("user_id").notNull(),
    kind: text("kind", { enum: ["albums", "tracks"] }).notNull(),
});

export const rankingBoard = pgTable(
    "ranking_board",
    {
        ...scope(),
        revision: integer("revision").notNull().default(0),
        shareLimit: integer("share_limit").notNull().default(0),
    },
    (t) => [
        primaryKey({ columns: [t.userId, t.kind] }),
        foreignKey({ columns: [t.userId], foreignColumns: [user.id] }).onDelete(
            "cascade",
        ),
        check(
            "ranking_scope",
            sql`kind IN ('albums','tracks') AND share_limit IN (0,10,50,100,500)`,
        ),
    ],
);

// An event refers to two albums or two recordings depending on its board.
// Keep past choices when the listener temporarily archives an album.
export const rankingEvent = pgTable(
    "ranking_event",
    {
        ...scope(),
        revision: integer("revision").notNull(),
        action: text("action", {
            enum: ["win", "tie", "skip", "move", "release"],
        }).notNull(),
        itemId: uuid("item_id").notNull(),
        otherId: uuid("other_id"),
        position: integer("position"),
    },
    (t) => [
        primaryKey({ columns: [t.userId, t.kind, t.revision] }),
        foreignKey({
            columns: [t.userId, t.kind],
            foreignColumns: [rankingBoard.userId, rankingBoard.kind],
        }).onDelete("cascade"),
        check(
            "ranking_action",
            sql`
    (action IN ('win','tie','skip') AND other_id IS NOT NULL AND other_id <> item_id AND position IS NULL)
    OR (action='move' AND position IS NOT NULL AND position > 0 AND other_id IS NULL)
    OR (action='release' AND other_id IS NULL AND position IS NULL)`,
        ),
    ],
);

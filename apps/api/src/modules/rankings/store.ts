import {
    and,
    db,
    desc,
    eq,
    rankingBoard,
    rankingEvent,
    sql,
} from "@melolist/db";
import {
    rank,
    limits,
    type Board,
    type Kind,
    type Entry,
    type Event,
    type Command,
    type SharedEntry,
} from "./engine";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const boardKey = (id: string, kind: Kind) =>
    and(eq(rankingBoard.userId, id), eq(rankingBoard.kind, kind));
const eventsKey = (id: string, kind: Kind) =>
    and(eq(rankingEvent.userId, id), eq(rankingEvent.kind, kind));

const eligibleAlbums = (
    id: string,
) => sql`SELECT g.id, g.title, g.primary_artist_credit AS artist, g.cover_art_url AS cover,
            extract(year from g.first_release_date)::int AS year,l.rating
        FROM user_library_item l JOIN release_group g ON g.id=l.release_group_id
        WHERE l.user_id=${id} AND l.heard AND NOT l.archived
          AND g.removed_at IS NULL AND g.merged_into_id IS NULL`;

export async function albumDuelStatus(id: string) {
    const {
        rows: [status],
    } = await db.execute<{ eligible: boolean; first: boolean }>(sql`
        WITH events AS (SELECT * FROM ranking_event WHERE user_id=${id} AND kind='albums'),
        placements AS (
            SELECT DISTINCT ON(item_id) item_id,action FROM events
            WHERE action IN ('move','release') ORDER BY item_id,revision DESC
        )
        SELECT EXISTS (
            SELECT 1 FROM (${eligibleAlbums(id)}) h
            WHERE NOT EXISTS (SELECT 1 FROM placements p WHERE p.item_id=h.id AND p.action='move')
            OFFSET 1
        ) AS eligible,
        NOT EXISTS (SELECT 1 FROM events WHERE action IN ('win','tie')) AS first`);
    return status!;
}

async function candidates(tx: Tx, id: string, kind: Kind) {
    const heard = eligibleAlbums(id);
    if (kind === "albums") {
        const { rows } = await tx.execute<Entry>(
            sql`SELECT h.*,h.title AS album FROM (${heard}) h ORDER BY h.id`,
        );
        return { entries: rows, pending: 0 };
    }
    // Same preference as the album page. A different edition only contributes
    // extra recordings explicitly rated by the listener.
    const { rows } = await tx.execute<Entry & { pending: number }>(sql`
        WITH heard AS (${heard}), chosen AS (
            SELECT h.*,e.id AS edition FROM heard h LEFT JOIN LATERAL (
                SELECT r.id FROM release r WHERE r.release_group_id=h.id
                AND r.removed_at IS NULL AND r.merged_into_id IS NULL
                AND EXISTS (SELECT FROM release_medium m JOIN release_track t ON t.medium_id=m.id WHERE m.release_id=r.id)
                ORDER BY (r.status='official') DESC NULLS LAST,r.release_date,r.title,r.id LIMIT 1
            ) e ON true
        ), appearances AS (
            SELECT c.id AS album_id, c.title AS album,c.artist,c.cover,c.year,t.recording_id AS id,t.title,true AS preferred
            FROM chosen c JOIN release_medium m ON m.release_id=c.edition JOIN release_track t ON t.medium_id=m.id
            UNION ALL
            SELECT c.id,c.title,c.artist,c.cover,c.year,t.recording_id,t.title,false
            FROM user_track_rating u JOIN release_track t ON t.recording_id=u.recording_id
            JOIN release_medium m ON m.id=t.medium_id JOIN release r ON r.id=m.release_id
            JOIN chosen c ON c.id=r.release_group_id WHERE u.user_id=${id} AND r.id<>c.edition
                AND r.removed_at IS NULL AND r.merged_into_id IS NULL
        ), tracks AS (
            SELECT DISTINCT ON (a.id) a.id,a.title,a.album,a.artist,a.cover,a.year,u.rating
            FROM appearances a LEFT JOIN user_track_rating u ON u.recording_id=a.id AND u.user_id=${id}
            ORDER BY a.id,a.preferred DESC,a.year,a.album_id,a.title
        )
        SELECT t.*,p.pending FROM (SELECT count(*)::int AS pending FROM chosen WHERE edition IS NULL) p
        LEFT JOIN tracks t ON true ORDER BY t.id`);
    return {
        entries: rows
            .filter((r) => r.id)
            .map((r) => ({
                id: r.id,
                title: r.title,
                album: r.album,
                artist: r.artist,
                cover: r.cover,
                year: r.year,
                rating: r.rating,
            })),
        pending: rows[0]?.pending ?? 0,
    };
}

async function history(tx: Tx, id: string, kind: Kind) {
    const events = await tx
        .select()
        .from(rankingEvent)
        .where(eventsKey(id, kind))
        .orderBy(rankingEvent.revision);
    return events.map(({ action, itemId, otherId, position }): Event => {
        if (action === "move") return { action, itemId, position: position! };
        if (action === "release") return { action, itemId };
        return { action, itemId, otherId: otherId! };
    });
}

async function load(
    tx: Tx,
    id: string,
    kind: Kind,
    shared: boolean,
): Promise<Board | null> {
    const [prefs] = await tx
        .select()
        .from(rankingBoard)
        .where(boardKey(id, kind));
    if (shared && !prefs?.shareLimit) return null;
    return {
        kind,
        revision: prefs?.revision ?? 0,
        shareLimit: prefs?.shareLimit ?? 0,
        ...(await candidates(tx, id, kind)),
        history: await history(tx, id, kind),
    };
}
const snapshot = {
    isolationLevel: "repeatable read",
    accessMode: "read only",
} as const;
export function getBoard(id: string, kind: Kind) {
    return db.transaction(
        async (tx) => (await load(tx, id, kind, false))!,
        snapshot,
    );
}

export async function published(id: string) {
    const boards = await db.transaction(
        async (tx) => [
            await load(tx, id, "albums", true),
            await load(tx, id, "tracks", true),
        ],
        snapshot,
    );
    const result: Partial<Record<Kind, SharedEntry[]>> = {};
    for (const board of boards) {
        if (!board) continue;
        result[board.kind] = rank(board.entries, board.history)
            .slice(0, board.shareLimit)
            .map(({ id, artist, cover, title, album, year }) => ({
                id,
                artist,
                cover,
                title,
                album,
                year,
            }));
    }
    return result;
}

export async function saveCommand(
    id: string,
    kind: Kind,
    revision: number,
    command: Command,
) {
    return db.transaction(async (tx) => {
        // Serialize first writes too. Reject a retry from an older tab.
        await tx
            .insert(rankingBoard)
            .values({ userId: id, kind })
            .onConflictDoNothing();
        const [board] = await tx
            .select()
            .from(rankingBoard)
            .where(boardKey(id, kind))
            .for("update");
        if (board?.revision !== revision) return null;
        if (command.action === "share") {
            if (command.limit !== 0 && !limits.some((n) => n === command.limit))
                return null;
        } else if (command.action === "undo") {
            const [last] = await tx
                .select()
                .from(rankingEvent)
                .where(eventsKey(id, kind))
                .orderBy(desc(rankingEvent.revision))
                .limit(1);
            if (!last) return null;
            await tx
                .delete(rankingEvent)
                .where(
                    and(
                        eventsKey(id, kind),
                        eq(rankingEvent.revision, last.revision),
                    ),
                );
        } else {
            const { entries } = await candidates(tx, id, kind);
            const ids = new Set(entries.map((e) => e.id));
            if (!ids.has(command.itemId)) return null;
            if (
                "otherId" in command &&
                (command.itemId === command.otherId ||
                    !ids.has(command.otherId))
            )
                return null;
            if (
                command.action === "move" &&
                (command.position > entries.length || command.position < 1)
            )
                return null;
            await tx.insert(rankingEvent).values({
                userId: id,
                kind,
                revision: revision + 1,
                action: command.action,
                itemId: command.itemId,
                otherId: "otherId" in command ? command.otherId : null,
                position: command.action === "move" ? command.position : null,
            });
        }
        await tx
            .update(rankingBoard)
            .set({
                revision: revision + 1,
                shareLimit:
                    command.action === "share"
                        ? command.limit
                        : board.shareLimit,
            })
            .where(boardKey(id, kind));
        return { revision: revision + 1 };
    });
}

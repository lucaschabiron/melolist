import { localArtist } from "../catalog/identity";
import {
    db,
    sql,
    eq,
    and,
    desc,
    userActivity,
    userLibraryItem,
    diaryEntry,
    release,
    inArray,
    userReview,
} from "@melolist/db";
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export const publicAlbums = and(
    eq(userLibraryItem.heard, true),
    eq(userLibraryItem.archived, false),
);
export type EntryChange = {
    rating?: number | null;
    heard?: boolean;
    wanted?: boolean;
    favorite?: boolean;
    archived?: boolean;
    copies?: Record<string, number>;
    copyEditions?: Record<string, string[]>;
    date?: Date;
    logId?: string;
};
export function diaryDate(input: string) {
    const day = input.slice(0, 10);
    if (
        input !== day &&
        (!input.startsWith(day + "T") || !Number.isFinite(Date.parse(input)))
    )
        return null;
    const date = new Date(day + "T12:00:00Z");
    if (
        !/^\d{4}-\d\d-\d\d$/.test(day) ||
        !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== day ||
        date.getTime() > Date.now() + 26 * 3600000
    )
        return null;
    return date;
}
// Rank the full diary before filtering by month. A January repeat may
// have been first logged in December. Private note text never enters a recap.
export async function monthlyRecap(userId: string, requested?: string) {
    const dates = await db.execute<{ month: string }>(sql`
        SELECT DISTINCT to_char(listened_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month
        FROM diary_entry WHERE user_id = ${userId} ORDER BY month DESC`);
    const months = dates.rows.map((row) => row.month);
    const month = requested ?? months[0];
    if (!month || !months.includes(month))
        return { months, month, records: [] };
    const result = await db.execute<{
        first: boolean;
        at: Date;
        title: string;
        artist: string;
        id: string;
        cover: string | null;
        excerpt: string | null;
    }>(sql`
        WITH diary AS (
            SELECT release_group_id, listened_at,
                row_number() OVER (PARTITION BY release_group_id
                    ORDER BY listened_at, created_at, id) = 1 AS first
            FROM diary_entry WHERE user_id = ${userId}
        ), selected AS (
            SELECT * FROM diary
            WHERE to_char(listened_at AT TIME ZONE 'UTC', 'YYYY-MM') = ${month}
        ), highlights AS (
            (SELECT * FROM selected WHERE first ORDER BY listened_at, release_group_id LIMIT 1)
            UNION ALL
            (SELECT * FROM selected WHERE NOT first ORDER BY listened_at DESC, release_group_id LIMIT 1)
        )
        SELECT h.first, h.listened_at AS at, a.id, a.title, a.primary_artist_credit AS artist,
            a.cover_art_url AS cover,
            (SELECT CASE WHEN length(body) > 180 THEN left(body, 179) || '…' ELSE body END
                FROM user_review WHERE user_id = ${userId} AND release_group_id = a.id
                    AND is_main ORDER BY created_at DESC LIMIT 1) AS excerpt
        FROM highlights h JOIN release_group a ON h.release_group_id = a.id
        ORDER BY h.first DESC`);
    return { months, month, records: result.rows };
}

async function lock(tx: Tx, userId: string, releaseGroupId: string) {
    await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${userId} || ':' || ${releaseGroupId},0))`,
    );
}
async function latest(tx: Tx, userId: string, group: string) {
    const [row] = await tx
        .select({ at: diaryEntry.at })
        .from(diaryEntry)
        .where(
            and(
                eq(diaryEntry.userId, userId),
                eq(diaryEntry.releaseGroupId, group),
            ),
        )
        .orderBy(desc(diaryEntry.at))
        .limit(1);
    return row?.at ?? null;
}

// Serialize per album, including the first write. A rating or review marks
// an album as heard but only a user-provided date adds a diary entry.
export async function saveEntry(
    tx: Tx,
    userId: string,
    releaseGroupId: string,
    change: EntryChange,
    review = false,
) {
    await lock(tx, userId, releaseGroupId);
    const [old] = await tx
        .select()
        .from(userLibraryItem)
        .where(
            and(
                eq(userLibraryItem.userId, userId),
                eq(userLibraryItem.releaseGroupId, releaseGroupId),
            ),
        );
    const rating =
        change.rating === undefined ? (old?.rating ?? null) : change.rating;
    const heard =
        !!change.date ||
        change.rating != null ||
        review ||
        (change.heard ?? old?.heard ?? false);
    if (!heard && old?.heard) {
        const [r] = await tx
            .select({ id: userReview.id })
            .from(userReview)
            .where(
                and(
                    eq(userReview.userId, userId),
                    eq(userReview.releaseGroupId, releaseGroupId),
                ),
            )
            .limit(1);
        if (r || rating !== null || old.listenedAt) return null;
    }
    const wanted =
        change.date || change.rating != null || review || change.heard
            ? false
            : (change.wanted ?? old?.wanted ?? false);
    const favorite = change.favorite ?? old?.favorite ?? false;
    const archived = change.archived ?? old?.archived ?? false;
    const copies = change.copies ?? old?.copies ?? {};
    const owned = Object.values(copies).some((n) => n > 0);
    // Each ID identifies one physical copy. Unassigned copies need no edition.
    // Older clients still send counts only, so keep assignments up to that count.
    const copyEditions: Record<string, string[]> = {};
    for (const [format, ids] of Object.entries(
        change.copyEditions ?? old?.copyEditions ?? {},
    )) {
        const count = copies[format] ?? 0;
        if (change.copyEditions && ids.length > count) return null;
        if (count && ids.length) copyEditions[format] = ids.slice(0, count);
    }
    const selected = [...new Set(Object.values(copyEditions).flat())];
    if (change.copyEditions && selected.length) {
        const valid = await tx
            .select({ id: release.id })
            .from(release)
            .where(
                and(
                    eq(release.releaseGroupId, releaseGroupId),
                    inArray(release.id, selected),
                    sql`${release.removedAt} IS NULL AND ${release.mergedIntoId} IS NULL`,
                ),
            );
        if (valid.length !== selected.length) return null;
    }
    const base = { userId, releaseGroupId };
    let listenedAt = old?.listenedAt ?? null;
    if (change.date) {
        const inserted = await tx
            .insert(diaryEntry)
            .values({ ...base, id: change.logId, at: change.date })
            .onConflictDoNothing()
            .returning();
        if (!inserted.length) {
            const [prior] = await tx
                .select()
                .from(diaryEntry)
                .where(
                    and(
                        eq(diaryEntry.id, change.logId!),
                        eq(diaryEntry.userId, userId),
                        eq(diaryEntry.releaseGroupId, releaseGroupId),
                    ),
                );
            return old && prior?.at.getTime() === change.date.getTime()
                ? { ...old, listenInserted: false }
                : null;
        }
        listenedAt = await latest(tx, userId, releaseGroupId);
    }
    const status = heard
        ? ("listened" as const)
        : wanted
          ? ("backlog" as const)
          : ("shelved" as const);
    const fields = {
        status,
        rating,
        favorite,
        heard,
        wanted,
        archived,
        owned,
        copies,
        copyEditions,
        listenedAt,
        updatedAt: new Date(),
    };
    const [item] = await tx
        .insert(userLibraryItem)
        .values({ ...base, ...fields })
        .onConflictDoUpdate({
            target: [userLibraryItem.userId, userLibraryItem.releaseGroupId],
            set: fields,
        })
        .returning();
    const posts: (typeof userActivity.$inferInsert)[] = [];
    if (!review && change.rating != null && old?.rating !== rating)
        posts.push({ ...base, type: "rated", rating });
    if (change.favorite && !old?.favorite)
        posts.push({ ...base, type: "loved" });
    if (change.date && !review && !posts.length)
        posts.push({ ...base, type: "revisited" });
    if (posts.length) await tx.insert(userActivity).values(posts);
    return { ...item!, listenInserted: !!change.date };
}
export async function editListen(
    userId: string,
    id: string,
    date: Date | null | undefined,
    note?: string | null,
) {
    if (date === undefined && note === undefined) return false;
    return db.transaction(async (tx) => {
        const match = and(eq(diaryEntry.userId, userId), eq(diaryEntry.id, id));
        const [entry] = await tx.select().from(diaryEntry).where(match);
        if (!entry) return false;
        await lock(tx, userId, entry.releaseGroupId);
        const result =
            date === null
                ? await tx.delete(diaryEntry).where(match)
                : await tx
                      .update(diaryEntry)
                      .set({
                          at: date,
                          note:
                              note === undefined
                                  ? undefined
                                  : note?.trim() || null,
                      })
                      .where(match);
        if (!result.rowCount) return false;
        if (date === undefined) return true;
        await tx
            .update(userLibraryItem)
            .set({ listenedAt: await latest(tx, userId, entry.releaseGroupId) })
            .where(
                and(
                    eq(userLibraryItem.userId, userId),
                    eq(userLibraryItem.releaseGroupId, entry.releaseGroupId),
                ),
            );
        return true;
    });
}

export async function artistsFor(userId: string, mbid?: string) {
    const id = mbid ? (await localArtist(mbid))?.id : null;
    if (mbid && !id) return [];
    const { rows } = await db.execute<{
        mbid: string;
        name: string;
        image: string | null;
        favorite: boolean;
        average: number | null;
        rated: number;
    }>(sql`
 SELECT a.id AS mbid,a.name,a.image_url AS image,f.user_id IS NOT NULL AS favorite,
 (round(avg(l.rating)/10,1))::float AS average,count(l.rating)::int AS rated
 FROM artist a LEFT JOIN favorite_artist f ON f.artist_id=a.id AND f.user_id=${userId}
 LEFT JOIN release_group g ON g.artist_id=a.id AND g.release_type='album'
 LEFT JOIN user_library_item l ON l.release_group_id=g.id AND l.user_id=${userId} AND l.heard AND NOT l.archived
 WHERE ${id ? sql`a.id=${id}` : sql`f.user_id IS NOT NULL`}
 GROUP BY a.id,f.user_id ORDER BY a.name`);
    return rows;
}

// New clients reuse one UUID for the lifetime of the review form. Serialize
// before checking it, so even concurrent retries produce one feed post and
// (when a date was supplied) one diary entry.
export function createReview(
    userId: string,
    releaseGroupId: string,
    draft: {
        requestId?: string;
        date?: Date;
        rating: number;
        body: string;
        tags: string[];
    },
) {
    const { requestId, date, rating, body, tags } = draft;
    return db.transaction(async (tx) => {
        if (requestId) {
            await lock(tx, userId, releaseGroupId);
            const [existing] = await tx
                .select()
                .from(userReview)
                .where(eq(userReview.id, requestId));
            const [listen] = await tx
                .select()
                .from(diaryEntry)
                .where(eq(diaryEntry.id, requestId));
            if (existing) {
                if (
                    existing.userId !== userId ||
                    existing.releaseGroupId !== releaseGroupId ||
                    existing.rating !== rating ||
                    existing.body !== body ||
                    JSON.stringify(existing.tags) !== JSON.stringify(tags) ||
                    listen?.at.getTime() !== date?.getTime() ||
                    (listen &&
                        (listen.userId !== userId ||
                            listen.releaseGroupId !== releaseGroupId))
                )
                    return null;
                return { ...existing, listenInserted: false };
            }
            if (listen) return null;
        }
        const item = await saveEntry(
            tx,
            userId,
            releaseGroupId,
            { rating, date, logId: requestId },
            true,
        );
        if (!item) return null;
        await tx
            .update(userReview)
            .set({ isMain: false, updatedAt: new Date() })
            .where(
                and(
                    eq(userReview.userId, userId),
                    eq(userReview.releaseGroupId, releaseGroupId),
                    eq(userReview.isMain, true),
                ),
            );
        const [created] = await tx
            .insert(userReview)
            .values({
                id: requestId,
                userId,
                releaseGroupId,
                rating,
                body,
                tags,
                isMain: true,
            })
            .returning();
        await tx.insert(userActivity).values({
            userId,
            releaseGroupId,
            reviewId: created!.id,
            type: "reviewed",
            rating,
        });
        return { ...created!, listenInserted: item.listenInserted };
    });
}

export function editReview(
    userId: string,
    review: { id: string; releaseGroupId: string },
    fields: { rating: number; body: string; tags: string[] },
) {
    return db.transaction(async (tx) => {
        await lock(tx, userId, review.releaseGroupId);
        const updatedAt = new Date();
        const [updated] = await tx
            .update(userReview)
            .set({ ...fields, updatedAt })
            .where(
                and(
                    eq(userReview.id, review.id),
                    eq(userReview.userId, userId),
                ),
            )
            .returning();
        // Another review can become the main one while the editor is open.
        if (updated?.isMain) {
            await tx
                .update(userLibraryItem)
                .set({
                    rating: fields.rating,
                    heard: true,
                    wanted: false,
                    updatedAt,
                })
                .where(
                    and(
                        eq(userLibraryItem.userId, userId),
                        eq(
                            userLibraryItem.releaseGroupId,
                            updated.releaseGroupId,
                        ),
                    ),
                );
        }
        return updated;
    });
}

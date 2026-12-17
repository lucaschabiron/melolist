import { db, sql, activityComment, activityLike, and, eq } from "@melolist/db";
import type { parseCursor } from "./home";

type Cursor = NonNullable<ReturnType<typeof parseCursor>>;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type Reactions = { likes: number; liked: boolean; comments: number };
type Comment = {
    id: string;
    handle: string;
    avatar: string | null;
    body: string;
    at: string;
    canDelete: boolean;
};

export function visibleActivity(reviews = false) {
    return sql`((a.type='reviewed' AND a.review_id IS NOT NULL)
        ${reviews ? sql`` : sql`OR a.type IN ('loved','listened','rated','revisited')`})`;
}

// Outer alias s is the activity. Private commenters are only visible to
// themselves, the post owner and approved followers who can also see the post.
export function visibleComments(viewer: string) {
    return sql`FROM activity_comment c
        JOIN "user" author ON author.id=c.user_id
        LEFT JOIN user_profile privacy ON privacy."userId"=c.user_id
        WHERE c.activity_id=s.id AND author.email_verified AND author.username IS NOT NULL
        AND (privacy."isPrivate" IS NOT TRUE OR c.user_id=${viewer} OR s.user_id=${viewer}
             OR EXISTS(SELECT 1 FROM user_follow f WHERE f.follower_id=${viewer}
                AND f.following_id=c.user_id AND NOT f.pending))`;
}

export function reactionFields(viewer: string) {
    return sql`
        (SELECT count(*)::int FROM activity_like l WHERE l.activity_id=s.id) AS likes,
        EXISTS(SELECT 1 FROM activity_like l WHERE l.activity_id=s.id AND l.user_id=${viewer}) AS liked,
        (SELECT count(*)::int ${visibleComments(viewer)}) AS comments`;
}

async function access(
    tx: Transaction,
    id: string,
    viewer: string,
    write: boolean,
) {
    // Re-check the current audience even when the caller has an old feed open.
    const { rows } = await tx.execute<{ owner: string }>(sql`
        SELECT a.user_id AS owner FROM user_activity a
        JOIN "user" u ON u.id=a.user_id
        JOIN release_group g ON g.id=a.release_group_id
        LEFT JOIN user_profile p ON p."userId"=u.id
        WHERE a.id=${id} AND ${visibleActivity()}
        AND g.musicbrainz_id IS NOT NULL AND g.removed_at IS NULL AND g.merged_into_id IS NULL
        AND u.email_verified AND u.username IS NOT NULL
        AND EXISTS(SELECT 1 FROM "user" me WHERE me.id=${viewer} AND me.email_verified AND me.username IS NOT NULL)
        AND (a.user_id=${viewer} OR p."isPrivate" IS NOT TRUE
            OR EXISTS(SELECT 1 FROM user_follow f WHERE f.following_id=a.user_id AND f.follower_id=${viewer} AND NOT f.pending))
        ${write ? sql`FOR UPDATE OF a` : sql``}`);
    return rows[0]?.owner;
}

export async function setLike(id: string, viewer: string, liked: boolean) {
    return db.transaction(async (tx) => {
        if (!(await access(tx, id, viewer, true))) return null;
        if (liked) {
            await tx
                .insert(activityLike)
                .values({ activityId: id, userId: viewer })
                .onConflictDoNothing();
        } else {
            await tx
                .delete(activityLike)
                .where(
                    and(
                        eq(activityLike.activityId, id),
                        eq(activityLike.userId, viewer),
                    ),
                );
        }
        const { rows } = await tx.execute<{ likes: number }>(
            sql`SELECT count(*)::int AS likes FROM activity_like WHERE activity_id=${id}`,
        );
        return { likes: rows[0]!.likes, liked };
    });
}

const pageSize = 15;

async function readPage(
    tx: Transaction,
    id: string,
    viewer: string,
    before?: Cursor,
) {
    const { rows } = await tx.execute<Comment>(sql`
        SELECT c.id,c.body,c.username AS handle,c.image AS avatar,
          (c.user_id=${viewer} OR s.user_id=${viewer}) AS "canDelete",
          to_char(c.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at
        FROM user_activity s CROSS JOIN LATERAL (
          SELECT c.*,author.username,author.image ${visibleComments(viewer)}
          ${before ? sql`AND (c.created_at,c.id)<(${before.at}::timestamptz,${before.id}::uuid)` : sql``}
          ORDER BY c.created_at DESC,c.id DESC LIMIT ${pageSize + 1}
        ) c
        WHERE s.id=${id} ORDER BY c.created_at DESC,c.id DESC`);
    const items = rows.slice(0, pageSize);
    const oldest = items.at(-1);
    const {
        rows: [stats],
    } = await tx.execute<
        Reactions & { privateAuthor: boolean; privatePost: boolean }
    >(sql`
        SELECT ${reactionFields(viewer)},coalesce(me."isPrivate",false) AS "privateAuthor",
            coalesce(p."isPrivate",false) AS "privatePost"
        FROM user_activity s LEFT JOIN user_profile p ON p."userId"=s.user_id
        LEFT JOIN user_profile me ON me."userId"=${viewer} WHERE s.id=${id}`);
    if (!stats) return null;
    return {
        ...stats,
        items: items.reverse(),
        before:
            rows.length > pageSize && oldest
                ? oldest.at + "_" + oldest.id
                : null,
    };
}

export async function comments(id: string, viewer: string, before?: Cursor) {
    return db.transaction(
        async (tx) => {
            if (!(await access(tx, id, viewer, false))) return null;
            return readPage(tx, id, viewer, before);
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}
export type CommentPage = NonNullable<Awaited<ReturnType<typeof comments>>>;

export async function postComment(
    id: string,
    viewer: string,
    commentId: string,
    body: string,
) {
    return db.transaction(async (tx) => {
        if (!(await access(tx, id, viewer, true))) return null;
        const saved = await tx
            .insert(activityComment)
            .values({ activityId: id, userId: viewer, id: commentId, body })
            .onConflictDoNothing()
            .returning({ id: activityComment.id });
        if (!saved.length) {
            const [existing] = await tx
                .select({ id: activityComment.id })
                .from(activityComment)
                .where(
                    and(
                        eq(activityComment.id, commentId),
                        eq(activityComment.userId, viewer),
                        eq(activityComment.activityId, id),
                        eq(activityComment.body, body),
                    ),
                );
            if (!existing) return null;
        }
        return readPage(tx, id, viewer);
    });
}

export async function deleteComment(
    id: string,
    viewer: string,
    commentId: string,
) {
    return db.transaction(async (tx) => {
        const owner = await access(tx, id, viewer, true);
        if (!owner) return false;
        const removed = await tx
            .delete(activityComment)
            .where(
                and(
                    eq(activityComment.id, commentId),
                    eq(activityComment.activityId, id),
                    owner === viewer
                        ? undefined
                        : eq(activityComment.userId, viewer),
                ),
            )
            .returning({ id: activityComment.id });
        return removed.length > 0;
    });
}

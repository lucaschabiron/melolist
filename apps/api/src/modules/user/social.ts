import { db, sql, userProfileTable, userFollow, and, eq } from "@melolist/db";

const member = sql`u.email_verified AND u.username IS NOT NULL`;
export const discoverable = sql`${member} AND p."isPrivate" IS NOT TRUE`;

export async function albumScores(id: string, except?: string) {
    const { rows } = await db.execute<{
        count: number;
        average: number | null;
    }>(sql`
        SELECT count(DISTINCT l.user_id)::int AS count, round(avg(l.rating)/10,1)::float AS average
        FROM user_library_item l JOIN "user" u ON u.id=l.user_id
        LEFT JOIN user_profile p ON p."userId"=u.id
        WHERE l.release_group_id=${id} AND l.heard AND NOT l.archived
        AND l.rating IS NOT NULL AND ${discoverable}
        ${except ? sql`AND u.id <> ${except}` : sql``}`);
    return rows[0]!;
}

type List = "followers" | "following" | "requests";

function connections(id: string, type: List, owner: boolean) {
    const incoming = type !== "following";
    const other = incoming ? sql`f.follower_id` : sql`f.following_id`;
    const userId = incoming ? sql`f.following_id` : sql`f.follower_id`;
    return sql`FROM user_follow f
        JOIN "user" u ON u.id = ${other}
        LEFT JOIN user_profile p ON p."userId" = u.id
        WHERE ${userId} = ${id} AND f.pending = ${type === "requests"}
        AND ${owner ? member : discoverable}`;
}

export async function requestCount(id: string) {
    const { rows } = await db.execute<{ count: number }>(
        sql`SELECT count(*)::int AS count ${connections(id, "requests", true)}`,
    );
    return rows[0]!.count;
}

export async function socialSummary(id: string, viewer: string) {
    const owner = id === viewer;
    const { rows } = await db.execute<{
        followers: number;
        following: number;
        isFollowing: boolean;
        followsYou: boolean;
    }>(sql`SELECT
        (SELECT count(*)::int ${connections(id, "followers", owner)}) AS followers,
        (SELECT count(*)::int ${connections(id, "following", owner)}) AS following,
        EXISTS(SELECT 1 FROM user_follow WHERE follower_id=${viewer} AND following_id=${id} AND NOT pending) AS "isFollowing",
        EXISTS(SELECT 1 FROM user_follow WHERE follower_id=${id} AND following_id=${viewer} AND NOT pending) AS "followsYou"`);
    return rows[0]!;
}

export async function listConnections(
    id: string,
    type: List,
    limit: number,
    offset: number,
    viewer: string,
) {
    const owner = id === viewer;
    if (type === "requests" && !owner) return { items: [], hasMore: false };
    const { rows } = await db.execute<{
        handle: string;
        imageUrl: string | null;
        bio: string | null;
        connectionId?: string;
    }>(sql`
        SELECT u.username AS handle, u.image AS "imageUrl",
            CASE WHEN p."isPrivate" IS NOT TRUE THEN left(p.bio,120) END AS bio
            ${owner && type !== "following" ? sql`, f.id AS "connectionId"` : sql``}
        ${connections(id, type, owner)}
        ORDER BY f.created_at DESC, u.username
        LIMIT ${limit + 1} OFFSET ${offset}`);
    return { items: rows.slice(0, limit), hasMore: rows.length > limit };
}

export async function follow(handle: string, viewer: string) {
    // Serialize with profile privacy changes, even before a profile row exists.
    return db.transaction(async (tx) => {
        const target = await tx.execute<{ id: string }>(sql`
            SELECT u.id FROM "user" u WHERE u.username=${handle} AND u.id<>${viewer} AND ${member}
            AND EXISTS(SELECT 1 FROM "user" v WHERE v.id=${viewer} AND v.email_verified AND v.username IS NOT NULL)
            FOR NO KEY UPDATE OF u`);
        const id = target.rows[0]?.id;
        if (!id) return;
        const [profile] = await tx
            .select({ private: userProfileTable.isPrivate })
            .from(userProfileTable)
            .where(eq(userProfileTable.userId, id));
        await tx
            .insert(userFollow)
            .values({
                followerId: viewer,
                followingId: id,
                pending: profile?.private ?? false,
            })
            .onConflictDoNothing();
        const [row] = await tx
            .select({ pending: userFollow.pending })
            .from(userFollow)
            .where(
                and(
                    eq(userFollow.followerId, viewer),
                    eq(userFollow.followingId, id),
                ),
            );
        return row;
    });
}

export async function updateProfile(
    id: string,
    updates: Partial<typeof userProfileTable.$inferInsert>,
) {
    await db.transaction(async (tx) => {
        if (updates.isPrivate !== undefined)
            await tx.execute(
                sql`SELECT id FROM "user" WHERE id=${id} FOR NO KEY UPDATE`,
            );
        await tx
            .insert(userProfileTable)
            .values({ ...updates, userId: id })
            .onConflictDoUpdate({
                target: userProfileTable.userId,
                set: updates,
            });
        if (updates.isPrivate === false)
            await tx
                .update(userFollow)
                .set({ pending: false })
                .where(
                    and(
                        eq(userFollow.followingId, id),
                        eq(userFollow.pending, true),
                    ),
                );
    });
}

export async function manageFollower(
    owner: string,
    id: string,
    action: "accept" | "decline" | "remove",
) {
    // The row ID changes after cancellation, so stale actions cannot approve a new request.
    const match = and(
        eq(userFollow.id, id),
        eq(userFollow.followingId, owner),
        eq(userFollow.pending, action !== "remove"),
    );
    const result =
        action === "accept"
            ? await db
                  .update(userFollow)
                  .set({ pending: false, createdAt: new Date() })
                  .where(match)
            : await db.delete(userFollow).where(match);
    return result.rowCount === 1;
}

export async function unfollow(handle: string, viewer: string) {
    // Always allow removing a relationship, even after a visibility change.
    await db.execute(sql`DELETE FROM user_follow f USING "user" u
        WHERE f.follower_id=${viewer} AND f.following_id=u.id AND u.username=${handle}`);
}

export async function sharedRatings(
    id: string,
    viewer: string,
    sort: "closest" | "furthest" = "closest",
    page = 0,
) {
    const size = 5;
    const { rows } = await db.execute<{
        mbid: string;
        title: string;
        artist: string;
        image: string | null;
        mine: number;
        theirs: number;
        total: number;
    }>(sql`SELECT g.id AS mbid, g.title, g.primary_artist_credit AS artist,
        g.cover_art_url AS image, a.rating/10.0::float AS mine, b.rating/10.0::float AS theirs,
        count(*) OVER()::int AS total
        FROM user_library_item a JOIN user_library_item b USING (release_group_id)
        JOIN release_group g ON g.id=a.release_group_id
        WHERE a.user_id=${viewer} AND b.user_id=${id}
            AND a.heard AND b.heard AND NOT a.archived AND NOT b.archived
            AND a.rating IS NOT NULL AND b.rating IS NOT NULL
        ORDER BY abs(a.rating-b.rating) ${sort === "closest" ? sql`ASC` : sql`DESC`},
            least(a.rating,b.rating) DESC, g.id
        LIMIT ${size} OFFSET ${page * size}`);
    const total = rows[0]?.total ?? 0;
    return {
        sort,
        page,
        total,
        more: (page + 1) * size < total,
        items: rows.map(({ mbid, title, artist, image, mine, theirs }) => ({
            mbid,
            title,
            artist,
            image,
            mine,
            theirs,
        })),
    };
}

export async function shelfPicks(id: string, viewer: string) {
    const { rows } = await db.execute<{
        mbid: string;
        title: string;
        artist: string;
        image: string | null;
        rating: number;
    }>(sql`SELECT g.id AS mbid, g.title, g.primary_artist_credit AS artist,
            g.cover_art_url AS image, l.rating/10.0::float AS rating
        FROM user_library_item l JOIN release_group g ON g.id=l.release_group_id
        JOIN "user" u ON u.id=l.user_id LEFT JOIN user_profile p ON p."userId"=u.id
        WHERE l.user_id=${id} AND ${discoverable}
            AND l.heard AND NOT l.archived AND l.rating IS NOT NULL
            AND g.removed_at IS NULL AND g.merged_into_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM user_library_item mine
                WHERE mine.user_id=${viewer} AND mine.release_group_id=g.id
                    AND (mine.heard OR mine.archived OR mine.wanted))
        ORDER BY l.rating DESC, l.favorite DESC, g.id
        LIMIT 3`);
    return rows;
}

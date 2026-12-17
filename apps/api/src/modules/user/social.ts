import { db, sql } from "@melolist/db";

// Use the same visibility rule for search, counts, lists and new follows.
export const discoverable = sql`u.email_verified AND u.username IS NOT NULL AND p."isPrivate" IS NOT TRUE`;

function connections(id: string, type: "followers" | "following") {
    const incoming = type === "followers";
    const other = incoming ? sql`f.follower_id` : sql`f.following_id`;
    const owner = incoming ? sql`f.following_id` : sql`f.follower_id`;
    return sql`FROM user_follow f
        JOIN "user" u ON u.id = ${other}
        LEFT JOIN user_profile p ON p."userId" = u.id
        WHERE ${owner} = ${id} AND ${discoverable}`;
}

export async function socialSummary(id: string, viewer: string) {
    const { rows } = await db.execute<{
        followers: number;
        following: number;
        isFollowing: boolean;
        followsYou: boolean;
    }>(sql`SELECT
        (SELECT count(*)::int ${connections(id, "followers")}) AS followers,
        (SELECT count(*)::int ${connections(id, "following")}) AS following,
        EXISTS(SELECT 1 FROM user_follow WHERE follower_id=${viewer} AND following_id=${id}) AS "isFollowing",
        EXISTS(SELECT 1 FROM user_follow WHERE follower_id=${id} AND following_id=${viewer}) AS "followsYou"`);
    return rows[0]!;
}

export async function listConnections(
    id: string,
    type: "followers" | "following",
    limit: number,
    offset: number,
) {
    const { rows } = await db.execute<{
        handle: string;
        imageUrl: string | null;
        bio: string | null;
    }>(sql`
        SELECT u.username AS handle, u.image AS "imageUrl", left(p.bio,120) AS bio
        ${connections(id, type)}
        ORDER BY f.created_at DESC, u.username
        LIMIT ${limit + 1} OFFSET ${offset}`);
    return { items: rows.slice(0, limit), hasMore: rows.length > limit };
}

export async function follow(handle: string, viewer: string) {
    // Check eligibility in the statement that writes the relationship.
    const { rows } = await db.execute<{ id: string }>(sql`
        WITH target AS (
            SELECT u.id FROM "user" u
            LEFT JOIN user_profile p ON p."userId"=u.id
            WHERE u.username=${handle} AND u.id<>${viewer} AND ${discoverable}
        ), inserted AS (
            INSERT INTO user_follow (follower_id, following_id)
            SELECT ${viewer}, id FROM target ON CONFLICT DO NOTHING
        )
        SELECT id FROM target`);
    return rows[0]?.id;
}

export async function unfollow(handle: string, viewer: string) {
    // Always allow removing a relationship, even after a visibility change.
    await db.execute(sql`DELETE FROM user_follow f USING "user" u
        WHERE f.follower_id=${viewer} AND f.following_id=u.id AND u.username=${handle}`);
}

export async function sharedRatings(id: string, viewer: string) {
    const { rows } = await db.execute<{
        mbid: string;
        title: string;
        artist: string;
        image: string | null;
        mine: number;
        theirs: number;
        total: number;
    }>(sql`SELECT g.musicbrainz_id AS mbid, g.title, g.primary_artist_credit AS artist,
        g.cover_art_url AS image, a.rating/10.0::float AS mine, b.rating/10.0::float AS theirs,
        count(*) OVER()::int AS total
        FROM user_library_item a JOIN user_library_item b USING (release_group_id)
        JOIN release_group g ON g.id=a.release_group_id
        WHERE a.user_id=${viewer} AND b.user_id=${id} AND g.musicbrainz_id IS NOT NULL
            AND a.rating IS NOT NULL AND b.rating IS NOT NULL
        ORDER BY least(a.rating,b.rating) DESC, a.rating+b.rating DESC, g.id
        LIMIT 5`);
    return {
        total: rows[0]?.total ?? 0,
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

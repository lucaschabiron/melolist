import {
    and,
    db,
    eq,
    inArray,
    releaseGroup,
    sql,
    user as userTable,
    userFollow,
    userProfileTable,
} from "@melolist/db";
import { status } from "elysia";
import {
    listConnections,
    requestCount,
    shelfPicks,
    socialSummary,
} from "./social";

async function visibleUserByHandle(handle: string, currentUserId: string) {
    const [target] = await db
        .select({
            user: userTable,
            profile: userProfileTable,
            pending: userFollow.pending,
        })
        .from(userTable)
        .leftJoin(userProfileTable, eq(userProfileTable.userId, userTable.id))
        .leftJoin(
            userFollow,
            and(
                eq(userFollow.followingId, userTable.id),
                eq(userFollow.followerId, currentUserId),
            ),
        )
        .where(eq(userTable.username, handle.toLowerCase()))
        .limit(1);
    if (!target) return null;
    const isOwnProfile = currentUserId === target.user.id;
    if (!isOwnProfile && !target.user.emailVerified) return null;
    return {
        ...target,
        isOwnProfile,
        privateProfile:
            !!target.profile?.isPrivate &&
            !isOwnProfile &&
            target.pending !== false,
    };
}

export async function hydratePins(ids: string[]) {
    if (!ids.length) return [];
    const rows = await db
        .select({
            id: releaseGroup.id,
            mbid: releaseGroup.id,
            title: releaseGroup.title,
            primaryArtistCredit: releaseGroup.primaryArtistCredit,
            firstReleaseDate: releaseGroup.firstReleaseDate,
            coverArtUrl: releaseGroup.coverArtUrl,
        })
        .from(releaseGroup)
        .where(inArray(releaseGroup.id, ids));
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => byId.get(id) ?? []);
}

// Only the profile header may show a masked identity. Lists return an explicit
// private state, while social and ranking endpoints conceal their existence.
export async function profileHeader(handle: string, viewer: string) {
    const target = await visibleUserByHandle(handle, viewer);
    if (!target) return status(404, { error: "user not found" });
    const {
        user: targetUser,
        profile,
        isOwnProfile,
        privateProfile: hidePrivateFields,
    } = target;
    const isPrivate = profile?.isPrivate ?? false;
    const [pinnedReleaseGroups, social, shared, requests] = await Promise.all([
        hidePrivateFields ? [] : hydratePins(profile?.pinnedAlbumIds ?? []),
        hidePrivateFields ? null : socialSummary(targetUser.id, viewer),
        hidePrivateFields || isOwnProfile
            ? null
            : compareRatings(targetUser.id, viewer, "furthest"),
        isOwnProfile && isPrivate ? requestCount(targetUser.id) : 0,
    ]);
    return {
        handle: targetUser.username ?? handle.toLowerCase(),
        displayName: targetUser.username ?? targetUser.name,
        imageUrl: targetUser.image ?? null,
        bio: hidePrivateFields ? null : (profile?.bio ?? null),
        location: hidePrivateFields ? null : (profile?.location ?? null),
        isPrivate,
        joinedAt: targetUser.createdAt.toISOString(),
        isOwnProfile,
        privateProfile: hidePrivateFields,
        pinnedReleaseGroups,
        social,
        shared,
        shelf:
            shared?.total && !isPrivate
                ? await shelfPicks(targetUser.id, viewer)
                : [],
        requested: target.pending === true,
        requests,
    };
}

export async function profileSection(handle: string, viewer: string) {
    const target = await visibleUserByHandle(handle, viewer);
    if (!target) return { response: status(404, { error: "user not found" }) };
    if (target.privateProfile)
        return {
            response: {
                privateProfile: true,
                message: "Private profile",
            } as const,
        };
    const { isOwnProfile } = target;
    return {
        user: { id: target.user.id },
        isOwnProfile,
        libraryFields(row: { owned: boolean; listenedAt: Date | null }) {
            return {
                owned: isOwnProfile && row.owned,
                listenedAt: isOwnProfile
                    ? (row.listenedAt?.toISOString() ?? null)
                    : null,
            };
        },
    };
}

export async function profileConnections(
    handle: string,
    viewer: string,
    type: "followers" | "following" | "requests",
    limit: number,
    offset: number,
) {
    const target = await visibleUserByHandle(handle, viewer);
    if (
        !target ||
        target.privateProfile ||
        !target.user.emailVerified ||
        (type === "requests" && !target.isOwnProfile)
    )
        return status(404, { error: "Profile unavailable" });
    return listConnections(target.user.id, type, limit, offset, viewer);
}

export async function sharedRatings(
    handle: string,
    viewer: string,
    sort: "closest" | "furthest" = "closest",
    page = 0,
) {
    const target = await visibleUserByHandle(handle, viewer);
    if (!target || target.isOwnProfile || target.privateProfile) return null;
    return compareRatings(target.user.id, viewer, sort, page);
}

async function compareRatings(
    id: string,
    viewer: string,
    sort: "closest" | "furthest",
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

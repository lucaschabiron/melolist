import { orderList, removeFromList } from "./lists";
import { reviewFields } from "./review";
import {
    albumDuelStatus,
    getBoard,
    published,
    saveCommand,
} from "../rankings/store";
import { resolveRecording, localArtist } from "../catalog/identity";
import {
    saveEntry,
    createReview,
    editReview,
    editListen,
    publicAlbums,
    artistsFor,
    diaryDate,
    monthlyRecap,
} from "./library";
import { removal, setHidden } from "./removal";
import { resolveAlbum } from "../catalog/hybrid";
import { Elysia, t } from "elysia";
import {
    and,
    artist,
    count,
    db,
    desc,
    eq,
    inArray,
    release,
    releaseGroup,
    releaseMedium,
    releaseTrack,
    sql,
    userActivity,
    userFollow,
    userLibraryItem,
    diaryEntry,
    albumRatingChange,
    favoriteArtist,
    musicList,
    musicListItem,
    userProfileTable,
    userReview,
    userTrackRating,
    recording,
    user as userTable,
} from "@melolist/db";
import {
    avatarKey,
    deleteObject,
    InvalidImageError,
    keyFromPublicUrl,
    processAvatar,
    publicUrl,
    putObject,
} from "@melolist/storage";
import { authPlugin } from "../../lib/auth-plugin";
import {
    albumScores,
    discoverable,
    manageFollower,
    updateProfile,
    requestCount,
    follow,
    unfollow,
    socialSummary,
    listConnections,
    sharedRatings,
    shelfPicks,
} from "./social";
import { setLike, comments, postComment, deleteComment } from "./interactions";
import { feed, parseCursor, discover } from "./home";
import { libraryStats } from "./stats";

const MAX_PINNED_ALBUMS = 4;

const UUID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIBRARY_STATUSES = [
    "backlog",
    "listening",
    "listened",
    "loved",
    "shelved",
] as const;

type LibraryStatus = (typeof LIBRARY_STATUSES)[number];

function parseLimitOffset(query: { limit?: string; offset?: string }) {
    const limit = Math.min(
        Math.max(Number.parseInt(query.limit ?? "25", 10) || 25, 1),
        100,
    );
    const offset = Math.max(Number.parseInt(query.offset ?? "0", 10) || 0, 0);
    return { limit, offset };
}

function ratingToDb(value: number) {
    if (!Number.isFinite(value) || value < 0 || value > 10) {
        return null;
    }
    return Math.round(value * 10);
}

function ratingFromDb(value: number | null) {
    return value === null ? null : value / 10;
}

function serializeReleaseGroup(row: {
    id: string;

    title: string;
    primaryArtistCredit: string;
    firstReleaseDate: string | null;
    coverArtUrl: string | null;
    artistMbid?: string | null;
}) {
    return {
        id: row.id,
        mbid: row.id,
        title: row.title,
        primaryArtistCredit: row.primaryArtistCredit,
        artistMbid: row.artistMbid ?? null,
        year: row.firstReleaseDate
            ? Number(row.firstReleaseDate.slice(0, 4))
            : null,
        coverArtUrl: row.coverArtUrl,
    };
}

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

async function albumByRef(mbid: string) {
    if (!UUID_RE.test(mbid)) return null;
    return (await resolveAlbum(mbid)) ?? null;
}

function serializeTrackRating(row: {
    recordingId: string;
    recordingMbid: string | null;
    rating: number;
    updatedAt: Date;
}) {
    return {
        recordingId: row.recordingId,
        recordingMbid: row.recordingMbid ?? row.recordingId,
        rating: ratingFromDb(row.rating)!,
        updatedAt: row.updatedAt.toISOString(),
    };
}

async function visibleActivityRows(
    userId: string,
    limit: number,
    offset: number,
) {
    const rows = await db
        .select({
            id: userActivity.id,
            type: userActivity.type,
            rating: userActivity.rating,
            libraryStatus: userActivity.status,
            reviewId: userActivity.reviewId,
            releaseGroupId: userActivity.releaseGroupId,
            createdAt: userActivity.createdAt,
            artistMbid: artist.id,
            releaseGroup,
        })
        .from(userActivity)
        .innerJoin(
            releaseGroup,
            eq(userActivity.releaseGroupId, releaseGroup.id),
        )
        .innerJoin(artist, eq(releaseGroup.artistId, artist.id))
        .where(
            and(
                eq(userActivity.userId, userId),
                eq(userActivity.hiddenOnProfile, false),
                inArray(userActivity.type, [
                    "rated",
                    "reviewed",
                    "revisited",
                    "loved",
                ]),
            ),
        )
        .orderBy(desc(userActivity.createdAt))
        .limit(limit)
        .offset(offset);
    return rows;
}

async function hydratePins(
    ids: string[],
    captions: Record<string, string> = {},
) {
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
    const byId = new Map(
        rows.map((row) => [
            row.id,
            { ...row, caption: captions[row.id] ?? null },
        ]),
    );
    return ids.flatMap((id) => byId.get(id) ?? []);
}

const rankingParams = t.Object({
    kind: t.Union([t.Literal("albums"), t.Literal("tracks")]),
});
const editionIds = t.Optional(
    t.Array(t.String({ format: "uuid" }), { maxItems: 999 }),
);
const rankingId = t.String({ format: "uuid" });
export const userController = new Elysia({
    name: "user",
    prefix: "/users",
})
    .use(authPlugin)
    .onBeforeHandle(({ set }) => {
        set.headers["cache-control"] = "private, no-store";
    })
    .get(
        "/me/rankings/:kind",
        ({ user, params }) => getBoard(user.id, params.kind),
        { auth: true, params: rankingParams },
    )
    .post(
        "/me/rankings/:kind",
        async ({ user, params, body, status }) => {
            const result = await saveCommand(
                user.id,
                params.kind,
                body.revision,
                body.command,
            );
            return (
                result ??
                status(409, {
                    error: "The ranking or library changed. Refresh and try again.",
                })
            );
        },
        {
            auth: true,
            params: rankingParams,
            body: t.Object({
                revision: t.Integer({ minimum: 0 }),
                command: t.Union([
                    t.Object({
                        action: t.Union([
                            t.Literal("win"),
                            t.Literal("tie"),
                            t.Literal("skip"),
                        ]),
                        itemId: rankingId,
                        otherId: rankingId,
                    }),
                    t.Object({
                        action: t.Literal("move"),
                        itemId: rankingId,
                        position: t.Integer({ minimum: 1 }),
                    }),
                    t.Object({
                        action: t.Literal("release"),
                        itemId: rankingId,
                    }),
                    t.Object({ action: t.Literal("undo") }),
                    t.Object({
                        action: t.Literal("share"),
                        limit: t.Integer({ minimum: 0, maximum: 500 }),
                    }),
                ]),
            }),
        },
    )
    .get(
        "/:handle/rankings",
        async ({ params, user, status }) => {
            const target = await visibleUserByHandle(params.handle, user.id);
            if (!target || target.privateProfile)
                return status(404, { error: "Rankings unavailable" });
            return published(target.user.id);
        },
        { auth: true, params: t.Object({ handle: t.String() }) },
    )
    .put(
        "/activity/:id/like",
        async ({ params, user, status }) => {
            const result =
                UUID_RE.test(params.id) &&
                (await setLike(params.id, user.id, true));
            return result || status(404, { error: "Activity unavailable" });
        },
        { auth: true },
    )
    .delete(
        "/activity/:id/like",
        async ({ params, user, status }) => {
            const result =
                UUID_RE.test(params.id) &&
                (await setLike(params.id, user.id, false));
            return result || status(404, { error: "Activity unavailable" });
        },
        { auth: true },
    )
    .get(
        "/activity/:id/comments",
        async ({ params, user, query, status }) => {
            const cursor = query.before ? parseCursor(query.before) : undefined;
            if (cursor === null)
                return status(400, { error: "Invalid cursor" });
            const result =
                UUID_RE.test(params.id) &&
                (await comments(params.id, user.id, cursor));
            return result || status(404, { error: "Activity unavailable" });
        },
        {
            auth: true,
            query: t.Object({
                before: t.Optional(t.String({ maxLength: 80 })),
            }),
        },
    )
    .post(
        "/activity/:id/comments",
        async ({ params, user, body, status }) => {
            const text = body.body.trim();
            if (!text || text.includes("\0") || !UUID_RE.test(body.id))
                return status(400, { error: "Invalid comment" });
            const result =
                UUID_RE.test(params.id) &&
                (await postComment(params.id, user.id, body.id, text));
            return result || status(404, { error: "Activity unavailable" });
        },
        {
            auth: true,
            body: t.Object({
                id: t.String(),
                body: t.String({ minLength: 1, maxLength: 1000 }),
            }),
        },
    )
    .delete(
        "/activity/:id/comments/:commentId",
        async ({ params, user, status }) => {
            if (
                !UUID_RE.test(params.id) ||
                !UUID_RE.test(params.commentId) ||
                !(await deleteComment(params.id, user.id, params.commentId))
            )
                return status(404, { error: "Comment unavailable" });
            return { ok: true };
        },
        { auth: true },
    )
    .get(
        "/me/feed",
        ({ user, query, status }) => {
            const cursor = query.before ? parseCursor(query.before) : undefined;
            if (
                cursor === null ||
                (cursor && (!query.scope || query.scope === "auto"))
            )
                return status(400, { error: "Invalid feed cursor" });
            return feed(
                user.id,
                query.scope ?? "auto",
                query.reviews === "1",
                cursor,
            );
        },
        {
            auth: true,
            query: t.Object({
                scope: t.Optional(
                    t.Union([
                        t.Literal("auto"),
                        t.Literal("community"),
                        t.Literal("mine"),
                        t.Literal("following"),
                    ]),
                ),
                reviews: t.Optional(t.Literal("1")),
                before: t.Optional(t.String({ maxLength: 80 })),
            }),
        },
    )
    .get("/me/discover", ({ user }) => discover(user.id), { auth: true })
    .put(
        "/me/backlog/:mbid",
        async ({ user, params, status }) => {
            const album = await albumByRef(params.mbid);
            if (!album) return status(404, { error: "Release not found" });
            // An older suggestion must never overwrite a rating or a newer status.
            const saved = await db
                .insert(userLibraryItem)
                .values({
                    userId: user.id,
                    releaseGroupId: album.id,
                    status: "backlog",
                    wanted: true,
                })
                .onConflictDoUpdate({
                    target: [
                        userLibraryItem.userId,
                        userLibraryItem.releaseGroupId,
                    ],
                    set: {
                        wanted: true,
                        status: "backlog",
                        updatedAt: new Date(),
                    },
                    setWhere: and(
                        eq(userLibraryItem.heard, false),
                        eq(userLibraryItem.archived, false),
                        eq(userLibraryItem.wanted, false),
                    ),
                })
                .returning({ id: userLibraryItem.id });
            return { added: saved.length > 0 };
        },
        { auth: true },
    )
    .get(
        "/me/follow-requests/count",
        async ({ user }) => ({ count: await requestCount(user.id) }),
        { auth: true },
    )
    .post(
        "/me/followers/:id",
        async ({ user, params, body, status }) => {
            if (
                !UUID_RE.test(params.id) ||
                !(await manageFollower(user.id, params.id, body.action))
            )
                return status(404, { error: "This relationship has changed." });
            return { ok: true };
        },
        {
            auth: true,
            body: t.Object({
                action: t.Union([
                    t.Literal("accept"),
                    t.Literal("decline"),
                    t.Literal("remove"),
                ]),
            }),
        },
    )

    .get(
        "/me",
        async ({ user }) => {
            const [profile] = await db
                .select()
                .from(userProfileTable)
                .where(eq(userProfileTable.userId, user.id))
                .limit(1);

            return {
                id: user.id,
                handle: user.username ?? null,
                displayName: user.username ?? user.name,
                email: user.email,
                imageUrl: user.image ?? null,
                bio: profile?.bio ?? null,
                location: profile?.location ?? null,
                isPrivate: profile?.isPrivate ?? false,
                pinnedReleaseGroupIds: profile?.pinnedAlbumIds ?? [],
                pins: await hydratePins(
                    profile?.pinnedAlbumIds ?? [],
                    profile?.pinCaptions,
                ),
                requests: await requestCount(user.id),
            };
        },
        { auth: true },
    )

    .get(
        "/search/handles",
        async ({ query, set }) => {
            set.headers["cache-control"] = "private, no-store";
            const term = query.q.trim().replace(/^@/, "").toLowerCase();
            if (!/^[a-z0-9_.]{2,30}$/.test(term)) return { users: [] };

            // Public profiles display the username. Never search the account
            // name or email. Use literal matching so underscores stay literal.
            const { rows } = await db.execute<{
                handle: string;
                imageUrl: string | null;
                bio: string | null;
            }>(sql`
                SELECT u.username AS handle, u.image AS "imageUrl", left(p.bio, 120) AS bio
                FROM "user" u LEFT JOIN user_profile p ON p."userId" = u.id
                WHERE ${discoverable}
                  AND ${
                      term.length < 3
                          ? sql`starts_with(u.username, ${term})`
                          : sql`strpos(u.username, ${term}) > 0`
                  }
                ORDER BY (u.username = ${term}) DESC,
                    strpos(u.username, ${term}), length(u.username), u.username
                LIMIT 12`);
            return { users: rows };
        },
        {
            auth: true,
            query: t.Object({ q: t.String({ minLength: 2, maxLength: 128 }) }),
        },
    )

    .put(
        "/:handle/follow",
        async ({ params: { handle }, user, status }) => {
            const result = await follow(handle.toLowerCase(), user.id);
            if (!result) return status(404, { error: "Profile unavailable" });
            return result;
        },
        { auth: true },
    )
    .delete(
        "/:handle/follow",
        async ({ params: { handle }, user }) => {
            await unfollow(handle.toLowerCase(), user.id);
            return { ok: true };
        },
        { auth: true },
    )
    .get(
        "/:handle/connections/:type",
        async ({ params: { handle, type }, query, user, status, set }) => {
            set.headers["cache-control"] = "private, no-store";
            const target = await visibleUserByHandle(handle, user.id);
            if (
                !target ||
                target.privateProfile ||
                !target.user.emailVerified ||
                (type === "requests" && !target.isOwnProfile)
            )
                return status(404, { error: "Profile unavailable" });
            const { limit, offset } = parseLimitOffset(query);
            return listConnections(
                target.user.id,
                type,
                limit,
                offset,
                user.id,
            );
        },
        {
            auth: true,
            params: t.Object({
                handle: t.String(),
                type: t.Union([
                    t.Literal("followers"),
                    t.Literal("following"),
                    t.Literal("requests"),
                ]),
            }),
            query: t.Object({
                limit: t.Optional(t.String()),
                offset: t.Optional(t.String()),
            }),
        },
    )
    .get(
        "/:handle",
        async ({ params: { handle }, user: currentUser, status, set }) => {
            set.headers["cache-control"] = "private, no-store";
            const target = await visibleUserByHandle(handle, currentUser.id);
            if (!target) return status(404, { error: "user not found" });
            const {
                user: targetUser,
                profile,
                isOwnProfile,
                privateProfile: hidePrivateFields,
            } = target;
            const isPrivate = profile?.isPrivate ?? false;
            const [pinnedReleaseGroups, social, shared, requests] =
                await Promise.all([
                    hidePrivateFields
                        ? []
                        : hydratePins(
                              profile?.pinnedAlbumIds ?? [],
                              profile?.pinCaptions,
                          ),
                    hidePrivateFields
                        ? null
                        : socialSummary(targetUser.id, currentUser.id),
                    hidePrivateFields || isOwnProfile
                        ? null
                        : sharedRatings(
                              targetUser.id,
                              currentUser.id,
                              "furthest",
                          ),
                    isOwnProfile && isPrivate ? requestCount(targetUser.id) : 0,
                ]);
            return {
                handle: targetUser.username ?? handle.toLowerCase(),
                displayName: targetUser.username ?? targetUser.name,
                imageUrl: targetUser.image ?? null,
                bio: hidePrivateFields ? null : (profile?.bio ?? null),
                location: hidePrivateFields
                    ? null
                    : (profile?.location ?? null),
                isPrivate,
                joinedAt: targetUser.createdAt.toISOString(),
                isOwnProfile,
                privateProfile: hidePrivateFields,
                pinnedReleaseGroups,
                social,
                shared,
                shelf:
                    shared?.total && !isPrivate
                        ? await shelfPicks(targetUser.id, currentUser.id)
                        : [],
                requested: target.pending === true,
                requests,
            };
        },
        {
            auth: true,
            params: t.Object({ handle: t.String() }),
        },
    )

    .get(
        "/:handle/shared",
        async ({ params, user, query, status }) => {
            const target = await visibleUserByHandle(params.handle, user.id);
            if (!target || target.isOwnProfile || target.privateProfile)
                return status(404, { error: "Comparison unavailable" });
            return sharedRatings(
                target.user.id,
                user.id,
                query.sort,
                Number(query.page),
            );
        },
        {
            auth: true,
            params: t.Object({ handle: t.String() }),
            query: t.Object({
                sort: t.Union([t.Literal("closest"), t.Literal("furthest")]),
                page: t.String({ pattern: "^[0-9]{1,8}$" }),
            }),
        },
    )

    .get(
        "/:handle/library/summary",
        async ({ params: { handle }, user: currentUser, status }) => {
            const target = await visibleUserByHandle(handle, currentUser.id);
            if (!target) return status(404, { error: "user not found" });
            if (target.privateProfile) {
                return {
                    privateProfile: true,
                    message: "Private profile",
                };
            }

            const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
            const [items, reviewCountRows, trackCountRows, ownedRows] =
                await Promise.all([
                    db
                        .select({
                            rating: userLibraryItem.rating,
                            status: sql<string>`case when ${userLibraryItem.favorite} then 'loved' else 'listened' end`,
                            artistId: releaseGroup.artistId,
                            artistName: artist.name,
                            addedAt: userLibraryItem.createdAt,
                            firstReleaseDate: releaseGroup.firstReleaseDate,
                            releaseType: releaseGroup.releaseType,
                        })
                        .from(userLibraryItem)
                        .innerJoin(
                            releaseGroup,
                            eq(userLibraryItem.releaseGroupId, releaseGroup.id),
                        )
                        .innerJoin(artist, eq(releaseGroup.artistId, artist.id))
                        .where(
                            and(
                                eq(userLibraryItem.userId, target.user.id),
                                publicAlbums,
                            ),
                        ),
                    db
                        .select({
                            value: count(),
                            recent: sql<number>`count(*) filter (where ${userReview.createdAt} >= ${weekAgo.toISOString()})::int`,
                        })
                        .from(userReview)
                        .where(eq(userReview.userId, target.user.id)),
                    db
                        .select({ value: count() })
                        .from(userTrackRating)
                        .where(eq(userTrackRating.userId, target.user.id)),
                    target.isOwnProfile
                        ? db
                              .select({ value: count() })
                              .from(userLibraryItem)
                              .where(
                                  and(
                                      eq(
                                          userLibraryItem.userId,
                                          target.user.id,
                                      ),
                                      eq(userLibraryItem.archived, false),
                                      eq(userLibraryItem.owned, true),
                                  ),
                              )
                        : [],
                ]);

            const ratedItems = items.filter((item) => item.rating !== null);
            const ratingSum = ratedItems.reduce(
                (sum, item) => sum + (item.rating ?? 0),
                0,
            );
            const statusBreakdown = Object.fromEntries(
                LIBRARY_STATUSES.map((libraryStatus) => [
                    libraryStatus,
                    items.filter((item) => item.status === libraryStatus)
                        .length,
                ]),
            ) as Record<LibraryStatus, number>;

            return {
                privateProfile: false,
                summary: {
                    ...libraryStats(items),
                    recentAdditions: items.filter(
                        (item) => item.addedAt >= weekAgo,
                    ).length,
                    recentReviews: reviewCountRows[0]?.recent ?? 0,
                    tracksRated: trackCountRows[0]?.value ?? 0,
                    libraryItems: items.length,
                    albumsRated: ratedItems.length,
                    reviews: reviewCountRows[0]?.value ?? 0,
                    distinctArtists: new Set(items.map((item) => item.artistId))
                        .size,
                    averageRating:
                        ratedItems.length > 0
                            ? ratingSum / ratedItems.length / 10
                            : null,
                    owned: ownedRows[0]?.value ?? 0,
                    statusBreakdown,
                },
            };
        },
        {
            auth: true,
            params: t.Object({ handle: t.String() }),
        },
    )

    .get(
        "/:handle/ratings",
        async ({ params: { handle }, query, user: currentUser, status }) => {
            const target = await visibleUserByHandle(handle, currentUser.id);
            if (!target) return status(404, { error: "user not found" });
            if (target.privateProfile) {
                return {
                    privateProfile: true,
                    message: "Private profile",
                };
            }

            const { limit, offset } = parseLimitOffset(query);
            const rows = await db
                .select({
                    id: userLibraryItem.id,
                    rating: userLibraryItem.rating,
                    status: userLibraryItem.status,
                    owned: userLibraryItem.owned,
                    listenedAt: userLibraryItem.listenedAt,
                    updatedAt: userLibraryItem.updatedAt,
                    artistMbid: artist.id,
                    releaseGroup,
                })
                .from(userLibraryItem)
                .innerJoin(
                    releaseGroup,
                    eq(userLibraryItem.releaseGroupId, releaseGroup.id),
                )
                .innerJoin(artist, eq(releaseGroup.artistId, artist.id))
                .where(
                    and(
                        eq(userLibraryItem.userId, target.user.id),
                        publicAlbums,
                        sql`${userLibraryItem.rating} IS NOT NULL`,
                    ),
                )
                .orderBy(desc(userLibraryItem.updatedAt))
                .limit(limit)
                .offset(offset);

            return {
                privateProfile: false,
                items: rows.map((row) => ({
                    id: row.id,
                    rating: ratingFromDb(row.rating)!,
                    status: row.status,
                    owned: target.isOwnProfile && row.owned,
                    listenedAt: target.isOwnProfile
                        ? (row.listenedAt?.toISOString() ?? null)
                        : null,
                    updatedAt: row.updatedAt.toISOString(),
                    releaseGroup: serializeReleaseGroup({
                        ...row.releaseGroup,
                        artistMbid: row.artistMbid,
                    }),
                })),
                limit,
                offset,
            };
        },
        {
            auth: true,
            params: t.Object({ handle: t.String() }),
            query: t.Object({
                limit: t.Optional(t.String()),
                offset: t.Optional(t.String()),
            }),
        },
    )

    .get(
        "/:handle/library",
        async ({ params: { handle }, query, user: currentUser, status }) => {
            const target = await visibleUserByHandle(handle, currentUser.id);
            if (!target) return status(404, { error: "user not found" });
            if (target.privateProfile) {
                return {
                    privateProfile: true,
                    message: "Private profile",
                };
            }

            const { limit, offset } = parseLimitOffset(query);
            const rows = await db
                .select({
                    id: userLibraryItem.id,
                    rating: userLibraryItem.rating,
                    favorite: userLibraryItem.favorite,
                    heard: userLibraryItem.heard,
                    owned: userLibraryItem.owned,
                    listenedAt: userLibraryItem.listenedAt,
                    updatedAt: userLibraryItem.updatedAt,
                    artistMbid: artist.id,
                    releaseGroup,
                })
                .from(userLibraryItem)
                .innerJoin(
                    releaseGroup,
                    eq(userLibraryItem.releaseGroupId, releaseGroup.id),
                )
                .innerJoin(artist, eq(releaseGroup.artistId, artist.id))
                .where(
                    and(
                        eq(userLibraryItem.userId, target.user.id),
                        query.status === "backlog" && target.isOwnProfile
                            ? and(
                                  eq(userLibraryItem.wanted, true),
                                  eq(userLibraryItem.archived, false),
                              )
                            : publicAlbums,
                        query.status === "loved"
                            ? eq(userLibraryItem.favorite, true)
                            : undefined,
                    ),
                )
                .orderBy(
                    desc(userLibraryItem.updatedAt),
                    desc(userLibraryItem.id),
                )
                .limit(limit)
                .offset(offset);

            return {
                privateProfile: false,
                items: rows.map((row) => ({
                    id: row.id,
                    rating: ratingFromDb(row.rating),
                    status: row.heard ? "listened" : "backlog",
                    favorite: row.favorite,
                    owned: target.isOwnProfile && row.owned,
                    listenedAt: target.isOwnProfile
                        ? (row.listenedAt?.toISOString() ?? null)
                        : null,
                    updatedAt: row.updatedAt.toISOString(),
                    releaseGroup: serializeReleaseGroup({
                        ...row.releaseGroup,
                        artistMbid: row.artistMbid,
                    }),
                })),
                limit,
                offset,
            };
        },
        {
            auth: true,
            params: t.Object({ handle: t.String() }),
            query: t.Object({
                status: t.Optional(
                    t.Union(LIBRARY_STATUSES.map((value) => t.Literal(value))),
                ),
                limit: t.Optional(t.String()),
                offset: t.Optional(t.String()),
            }),
        },
    )

    .get(
        "/:handle/reviews",
        async ({ params: { handle }, query, user: currentUser, status }) => {
            const target = await visibleUserByHandle(handle, currentUser.id);
            if (!target) return status(404, { error: "user not found" });
            if (target.privateProfile) {
                return {
                    privateProfile: true,
                    message: "Private profile",
                };
            }

            const { limit, offset } = parseLimitOffset(query);
            const rows = await db
                .select({
                    id: userReview.id,
                    rating: userReview.rating,
                    body: userReview.body,
                    tags: userReview.tags,
                    isMain: userReview.isMain,
                    createdAt: userReview.createdAt,
                    updatedAt: userReview.updatedAt,
                    artistMbid: artist.id,
                    releaseGroup,
                })
                .from(userReview)
                .innerJoin(
                    releaseGroup,
                    eq(userReview.releaseGroupId, releaseGroup.id),
                )
                .innerJoin(artist, eq(releaseGroup.artistId, artist.id))
                .where(eq(userReview.userId, target.user.id))
                .orderBy(desc(userReview.createdAt), desc(userReview.id))
                .limit(limit)
                .offset(offset);

            return {
                privateProfile: false,
                items: rows.map((row) => ({
                    id: row.id,
                    rating: ratingFromDb(row.rating)!,
                    body: row.body,
                    tags: row.tags,
                    isMain: row.isMain,
                    createdAt: row.createdAt.toISOString(),
                    updatedAt: row.updatedAt.toISOString(),
                    releaseGroup: serializeReleaseGroup({
                        ...row.releaseGroup,
                        artistMbid: row.artistMbid,
                    }),
                })),
                limit,
                offset,
            };
        },
        {
            auth: true,
            params: t.Object({ handle: t.String() }),
            query: t.Object({
                limit: t.Optional(t.String()),
                offset: t.Optional(t.String()),
            }),
        },
    )

    .get(
        "/:handle/tracks",
        async ({ params: { handle }, query, user: currentUser, status }) => {
            const target = await visibleUserByHandle(handle, currentUser.id);
            if (!target) return status(404, { error: "user not found" });
            if (target.privateProfile) {
                return {
                    privateProfile: true,
                    message: "Private profile",
                };
            }

            const { limit, offset } = parseLimitOffset(query);
            const ratingRows = await db
                .select({
                    id: userTrackRating.id,
                    title: recording.title,
                    lengthMs: recording.lengthMs,
                    recordingId: userTrackRating.recordingId,
                    recordingMbid: userTrackRating.recordingMbid,
                    rating: userTrackRating.rating,
                    updatedAt: userTrackRating.updatedAt,
                })
                .from(userTrackRating)
                .innerJoin(
                    recording,
                    eq(recording.id, userTrackRating.recordingId),
                )
                .where(eq(userTrackRating.userId, target.user.id))
                .orderBy(
                    desc(userTrackRating.rating),
                    desc(userTrackRating.updatedAt),
                )
                .limit(limit)
                .offset(offset);

            const recordingIds = ratingRows.map((row) => row.recordingId);
            const appearanceRows =
                recordingIds.length > 0
                    ? await db
                          .select({
                              recordingId: releaseTrack.recordingId,
                              trackTitle: releaseTrack.title,
                              trackNumber: releaseTrack.number,
                              trackPosition: releaseTrack.position,
                              lengthMs: releaseTrack.lengthMs,
                              artistMbid: artist.id,
                              releaseGroup,
                          })
                          .from(releaseTrack)
                          .innerJoin(
                              releaseMedium,
                              eq(releaseTrack.mediumId, releaseMedium.id),
                          )
                          .innerJoin(
                              release,
                              eq(releaseMedium.releaseId, release.id),
                          )
                          .innerJoin(
                              releaseGroup,
                              eq(release.releaseGroupId, releaseGroup.id),
                          )
                          .innerJoin(
                              artist,
                              eq(releaseGroup.artistId, artist.id),
                          )
                          .where(
                              inArray(releaseTrack.recordingId, recordingIds),
                          )
                    : [];

            const appearancesByRecording = new Map(
                appearanceRows.map((row) => [row.recordingId, row]),
            );

            return {
                privateProfile: false,
                items: ratingRows.map((row) => {
                    const appearance = appearancesByRecording.get(
                        row.recordingId,
                    );

                    return {
                        id: row.id,
                        recordingId: row.recordingId,
                        recordingMbid: row.recordingMbid ?? row.recordingId,
                        title:
                            appearance?.trackTitle ??
                            row.title ??
                            "Unknown recording",
                        number: appearance?.trackNumber ?? null,
                        position: appearance?.trackPosition ?? null,
                        lengthMs: appearance?.lengthMs ?? row.lengthMs,
                        rating: ratingFromDb(row.rating)!,
                        updatedAt: row.updatedAt.toISOString(),
                        releaseGroup: appearance
                            ? serializeReleaseGroup({
                                  ...appearance.releaseGroup,
                                  artistMbid: appearance.artistMbid,
                              })
                            : {
                                  id: null,
                                  mbid: null,
                                  title: "—",
                                  primaryArtistCredit: "",
                                  year: null,
                                  artistMbid: null,
                                  coverArtUrl: null,
                              },
                    };
                }),
                limit,
                offset,
            };
        },
        {
            auth: true,
            params: t.Object({ handle: t.String() }),
            query: t.Object({
                limit: t.Optional(t.String()),
                offset: t.Optional(t.String()),
            }),
        },
    )

    .get(
        "/:handle/activity",
        async ({ params: { handle }, query, user: currentUser, status }) => {
            const target = await visibleUserByHandle(handle, currentUser.id);
            if (!target) return status(404, { error: "user not found" });
            if (target.privateProfile) {
                return {
                    privateProfile: true,
                    message: "Private profile",
                };
            }

            const { limit, offset } = parseLimitOffset(query);
            const rows = await visibleActivityRows(
                target.user.id,
                limit,
                offset,
            );

            return {
                privateProfile: false,
                items: rows.map((row) => ({
                    id: row.id,
                    type: row.type,
                    rating: ratingFromDb(row.rating),
                    status: row.libraryStatus,
                    reviewId: row.reviewId,
                    createdAt: row.createdAt.toISOString(),
                    releaseGroup: serializeReleaseGroup({
                        ...row.releaseGroup,
                        artistMbid: row.artistMbid,
                    }),
                })),
                limit,
                offset,
            };
        },
        {
            auth: true,
            params: t.Object({ handle: t.String() }),
            query: t.Object({
                limit: t.Optional(t.String()),
                offset: t.Optional(t.String()),
            }),
        },
    )

    .post(
        "/me/avatar",
        async ({ body, user, status }) => {
            const file = body.file;
            if (!file) return status(400, { error: "file is required" });

            try {
                const buffer = await file.arrayBuffer();
                const { buffer: resized, contentType } = await processAvatar(
                    buffer,
                    file.type,
                );
                const key = avatarKey(user.id);
                await putObject(key, resized, contentType);
                const newUrl = publicUrl(key);

                const previousKey = keyFromPublicUrl(user.image);

                try {
                    await db
                        .update(userTable)
                        .set({ image: newUrl })
                        .where(eq(userTable.id, user.id));
                } catch (err) {
                    void deleteObject(key).catch(() => {});
                    throw err;
                }

                if (previousKey) {
                    void deleteObject(previousKey).catch(() => {});
                }

                return { imageUrl: newUrl };
            } catch (err) {
                if (err instanceof InvalidImageError) {
                    return status(400, { error: err.message });
                }
                throw err;
            }
        },
        {
            auth: true,
            body: t.Object({
                file: t.File({
                    type: [
                        "image/jpeg",
                        "image/png",
                        "image/webp",
                        "image/gif",
                        "image/avif",
                    ],
                    maxSize: "5m",
                }),
            }),
        },
    )

    .delete(
        "/me/avatar",
        async ({ user }) => {
            const previousKey = keyFromPublicUrl(user.image);
            await db
                .update(userTable)
                .set({ image: null })
                .where(eq(userTable.id, user.id));
            if (previousKey) {
                void deleteObject(previousKey).catch(() => {});
            }
            return { ok: true };
        },
        { auth: true },
    )

    .get(
        "/release-groups/:mbid/community",
        async ({ params: { mbid }, user, status, query }) => {
            const rg = await albumByRef(mbid);
            if (!rg) return status(404, { error: "release group not found" });
            const { limit, offset } = parseLimitOffset(query);
            // Match profile visibility. Do not expose private ratings via the
            // aggregate, archived reviews or account names without a handle.
            const visible = sql`u.id <> ${user.id} AND ${discoverable}`;
            const sort =
                query.sort === "highest"
                    ? sql`r.rating DESC,`
                    : query.sort === "lowest"
                      ? sql`r.rating ASC,`
                      : sql``;
            const [scores, reviews] = await Promise.all([
                albumScores(rg.id, user.id),
                db.execute(sql`
                    SELECT r.id,r.rating/10.0::float AS rating,r.body,r.tags,r.created_at AS "createdAt",
                           u.username AS handle, u.image
                    FROM user_review r JOIN "user" u ON u.id=r.user_id
                    LEFT JOIN user_profile p ON p."userId"=u.id
                    LEFT JOIN user_library_item l ON l.user_id=u.id AND l.release_group_id=r.release_group_id
                    WHERE r.release_group_id=${rg.id} AND l.archived IS NOT TRUE AND r.is_main AND trim(r.body)<>'' AND ${visible}
                    ORDER BY ${sort} r.created_at DESC,r.id DESC LIMIT ${limit + 1} OFFSET ${offset}`),
            ]);
            return {
                scores,
                items: reviews.rows.slice(0, limit),
                hasMore: reviews.rows.length > limit,
            };
        },
        {
            auth: true,
            params: t.Object({ mbid: t.String() }),
            query: t.Object({
                limit: t.Optional(t.String()),
                offset: t.Optional(t.String()),
                sort: t.Optional(
                    t.Union([
                        t.Literal("newest"),
                        t.Literal("highest"),
                        t.Literal("lowest"),
                    ]),
                ),
            }),
        },
    )

    .get(
        "/me/favorite-artists",
        async ({ user }) => ({ artists: await artistsFor(user.id) }),
        { auth: true },
    )
    .get(
        "/me/artist/:id",
        async ({ params, user, status }) => {
            if (!UUID_RE.test(params.id))
                return status(400, { error: "Invalid id" });
            return (
                (await artistsFor(user.id, params.id))[0] ??
                status(404, { error: "Unknown artist" })
            );
        },
        { auth: true },
    )
    .put(
        "/me/artist/:id",
        async ({ params, user, status, body }) => {
            if (!UUID_RE.test(params.id))
                return status(400, { error: "Invalid id" });
            const row = await localArtist(params.id);
            if (!row) return status(404, { error: "Unknown artist" });
            if (body.favorite)
                await db
                    .insert(favoriteArtist)
                    .values({ userId: user.id, artistId: row.id })
                    .onConflictDoNothing();
            else
                await db
                    .delete(favoriteArtist)
                    .where(
                        and(
                            eq(favoriteArtist.artistId, row.id),
                            eq(favoriteArtist.userId, user.id),
                        ),
                    );
            return { favorite: body.favorite };
        },
        { auth: true, body: t.Object({ favorite: t.Boolean() }) },
    )
    .get(
        "/me/lists",
        async ({ user }) => {
            const { rows } = await db.execute(sql`
 SELECT l.id,l.name,l.published,
 EXISTS (SELECT 1 FROM "user" u LEFT JOIN user_profile p ON p."userId"=u.id WHERE u.id=${user.id} AND ${discoverable}) AS "canPublish",
 coalesce(json_agg(json_build_object('mbid',g.id,'title',g.title,'artist',g.primary_artist_credit,'artistMbid',a.id,'cover',g.cover_art_url,'transition',i.transition) ORDER BY i.position NULLS LAST,i.added DESC,g.id) FILTER(WHERE g.id IS NOT NULL),'[]') AS items
 FROM music_list l LEFT JOIN music_list_item i ON i.list_id=l.id LEFT JOIN release_group g ON g.id=i.release_group_id LEFT JOIN artist a ON a.id=g.artist_id
 WHERE l.user_id=${user.id} GROUP BY l.id ORDER BY l.created_at DESC`);
            return { lists: rows };
        },
        { auth: true },
    )
    .post(
        "/me/lists",
        async ({ user, body, status }) => {
            const name = body.name.trim();
            if (!name) return status(400, { error: "Name required" });
            const [list] = await db
                .insert(musicList)
                .values({ userId: user.id, name })
                .onConflictDoNothing()
                .returning();
            return list ?? status(409, { error: "That name is taken" });
        },
        { auth: true, body: t.Object({ name: t.String({ maxLength: 80 }) }) },
    )
    .put(
        "/me/lists/:id/order",
        async ({ user, params, body, status }) => {
            const result = await orderList(user.id, params.id, body.steps);
            if (result === "missing")
                return status(404, { error: "Unknown list" });
            if (result === "invalid")
                return status(400, { error: "Invalid sequence" });
            if (result === "changed")
                return status(409, { error: "List membership changed" });
            return { ok: true };
        },
        {
            auth: true,
            params: t.Object({ id: t.String({ format: "uuid" }) }),
            body: t.Object({
                steps: t.Array(
                    t.Object({
                        mbid: t.String({ format: "uuid" }),
                        transition: t.String({ maxLength: 180 }),
                    }),
                    { minItems: 2 },
                ),
            }),
        },
    )
    .patch(
        "/me/lists/:id",
        async ({ user, params, body, status }) => {
            if (!UUID_RE.test(params.id))
                return status(400, { error: "Invalid id" });
            const match = and(
                eq(musicList.userId, user.id),
                eq(musicList.id, params.id),
            );
            const [list] = await db.select().from(musicList).where(match);
            if (!list) return status(404, { error: "Unknown list" });
            if (body.published !== undefined) {
                if (body.published) {
                    const { rows } = await db.execute(
                        sql`SELECT 1 FROM "user" u LEFT JOIN user_profile p ON p."userId"=u.id WHERE u.id=${user.id} AND ${discoverable}`,
                    );
                    if (!rows.length)
                        return status(403, {
                            error: "Only public profiles can publish lists",
                        });
                }
                await db
                    .update(musicList)
                    .set({ published: body.published })
                    .where(match);
                return { ok: true };
            }
            if (body.remove) {
                await db.delete(musicList).where(match);
                return { ok: true };
            }
            if (!body.mbid || !UUID_RE.test(body.mbid))
                return status(400, { error: "Invalid album" });
            const rg = await albumByRef(body.mbid);
            if (!rg) return status(404, { error: "Unknown album" });
            if (body.include)
                await db
                    .insert(musicListItem)
                    .values({ listId: list.id, releaseGroupId: rg.id })
                    .onConflictDoNothing();
            else await removeFromList(list.id, rg.id);
            return { ok: true };
        },
        {
            auth: true,
            body: t.Object({
                published: t.Optional(t.Boolean()),
                remove: t.Optional(t.Boolean()),
                mbid: t.Optional(t.String()),
                include: t.Optional(t.Boolean()),
            }),
        },
    )
    .patch(
        "/me/diary/:id",
        async ({ user, body, params, status }) => {
            const date =
                typeof body.date === "string"
                    ? diaryDate(body.date)
                    : body.date;
            if (
                !UUID_RE.test(params.id) ||
                (typeof body.date === "string" && !date) ||
                (date === undefined && body.note === undefined) ||
                (date === null && body.note !== undefined)
            )
                return status(400, { error: "Invalid entry" });
            if (!(await editListen(user.id, params.id, date, body.note)))
                return status(404, { error: "Unknown entry" });
            return { ok: true };
        },
        {
            auth: true,
            body: t.Object({
                date: t.Optional(t.Union([t.String(), t.Null()])),
                note: t.Optional(
                    t.Union([t.String({ maxLength: 280 }), t.Null()]),
                ),
            }),
        },
    )
    .get(
        "/me/collection",
        async ({ user }) => {
            const items = await db
                .select({
                    id: userLibraryItem.id,
                    mbid: releaseGroup.id,
                    title: releaseGroup.title,
                    artist: releaseGroup.primaryArtistCredit,
                    artistMbid: artist.id,
                    cover: releaseGroup.coverArtUrl,
                    type: releaseGroup.releaseType,
                    released: releaseGroup.firstReleaseDate,
                    status: userLibraryItem.status,
                    rating: userLibraryItem.rating,
                    owned: userLibraryItem.owned,
                    added: userLibraryItem.createdAt,
                    updated: userLibraryItem.updatedAt,
                    listened: userLibraryItem.listenedAt,
                    heard: userLibraryItem.heard,
                    favorite: userLibraryItem.favorite,
                    wanted: userLibraryItem.wanted,
                    archived: userLibraryItem.archived,
                    copies: userLibraryItem.copies,
                    copyEditions: userLibraryItem.copyEditions,
                    reviewed: sql<boolean>`exists(select 1 from user_review r where r.user_id=${user.id} and r.release_group_id=${releaseGroup.id})`,
                    plays: sql<number>`(select count(*)::int from diary_entry d where d.user_id=${user.id} and d.release_group_id=${releaseGroup.id})`,
                })
                .from(userLibraryItem)
                .innerJoin(
                    releaseGroup,
                    eq(releaseGroup.id, userLibraryItem.releaseGroupId),
                )
                .innerJoin(artist, eq(artist.id, releaseGroup.artistId))

                .where(eq(userLibraryItem.userId, user.id))
                .orderBy(
                    desc(userLibraryItem.updatedAt),
                    desc(userLibraryItem.id),
                );
            const duel =
                items.length >= 2 ? await albumDuelStatus(user.id) : null;
            return {
                firstDuel: !!(duel?.eligible && duel.first),
                items: items.map((r) => ({
                    ...r,
                    copyEditions: Object.keys(r.copyEditions).length
                        ? r.copyEditions
                        : undefined,
                    rating: ratingFromDb(r.rating),
                })),
            };
        },
        { auth: true },
    )
    .get(
        "/me/collection/recap",
        ({ user, query }) => monthlyRecap(user.id, query.month),
        {
            auth: true,
            query: t.Object({
                month: t.Optional(
                    t.String({ pattern: "^\\d{4}-(0[1-9]|1[0-2])$" }),
                ),
            }),
        },
    )

    .get(
        "/me/collection/history",
        async ({ user, query }) => {
            const { limit, offset } = parseLimitOffset(query);
            const events = await db
                .select({
                    id: diaryEntry.id,
                    at: diaryEntry.at,
                    note: diaryEntry.note,
                    mbid: releaseGroup.id,
                    title: releaseGroup.title,
                    artist: releaseGroup.primaryArtistCredit,
                    artistMbid: artist.id,
                    cover: releaseGroup.coverArtUrl,
                })
                .from(diaryEntry)
                .innerJoin(
                    releaseGroup,
                    eq(releaseGroup.id, diaryEntry.releaseGroupId),
                )
                .innerJoin(artist, eq(artist.id, releaseGroup.artistId))
                .where(
                    and(
                        eq(diaryEntry.userId, user.id),
                        query.album
                            ? eq(diaryEntry.releaseGroupId, query.album)
                            : undefined,
                    ),
                )
                .orderBy(
                    desc(diaryEntry.at),
                    desc(diaryEntry.createdAt),
                    desc(diaryEntry.id),
                )
                .limit(limit + 1)
                .offset(offset);
            return {
                items: events.slice(0, limit),
                hasMore: events.length > limit,
            };
        },
        {
            auth: true,
            query: t.Object({
                album: t.Optional(t.String({ format: "uuid" })),
                limit: t.Optional(t.String()),
                offset: t.Optional(t.String()),
            }),
        },
    )

    .get(
        "/me/library/release-groups/:mbid",
        async ({ params: { mbid }, user, status }) => {
            const rg = await albumByRef(mbid);
            if (!rg) return status(404, { error: "release group not found" });

            const [libraryItem] = await db
                .select()
                .from(userLibraryItem)
                .where(
                    and(
                        eq(userLibraryItem.userId, user.id),
                        eq(userLibraryItem.releaseGroupId, rg.id),
                    ),
                )
                .limit(1);

            const reviews = await db
                .select()
                .from(userReview)
                .where(
                    and(
                        eq(userReview.userId, user.id),
                        eq(userReview.releaseGroupId, rg.id),
                    ),
                )
                .orderBy(desc(userReview.createdAt), desc(userReview.id));
            const mainReview = reviews.find((r) => r.isMain);
            const history = await db
                .select({
                    id: diaryEntry.id,
                    at: diaryEntry.at,
                    note: diaryEntry.note,
                })
                .from(diaryEntry)
                .where(
                    and(
                        eq(diaryEntry.userId, user.id),
                        eq(diaryEntry.releaseGroupId, rg.id),
                    ),
                )
                .orderBy(
                    desc(diaryEntry.at),
                    desc(diaryEntry.createdAt),
                    desc(diaryEntry.id),
                );
            const changes = libraryItem
                ? await db
                      .select({
                          at: albumRatingChange.changedAt,
                          previous: albumRatingChange.previous,
                          rating: albumRatingChange.rating,
                      })
                      .from(albumRatingChange)
                      .where(eq(albumRatingChange.itemId, libraryItem.id))
                      .orderBy(desc(albumRatingChange.id))
                : [];
            return {
                history,
                ratingChanges: changes.map((change) => ({
                    at: change.at,
                    previous: ratingFromDb(change.previous),
                    rating: ratingFromDb(change.rating),
                })),
                reviews: reviews.map((r) => ({
                    ...r,
                    rating: ratingFromDb(r.rating),
                })),
                libraryItem: libraryItem
                    ? {
                          id: libraryItem.id,
                          status: libraryItem.status,
                          heard: libraryItem.heard,
                          wanted: libraryItem.wanted,
                          favorite: libraryItem.favorite,
                          archived: libraryItem.archived,
                          copies: libraryItem.copies,
                          copyEditions: libraryItem.copyEditions,
                          rating: ratingFromDb(libraryItem.rating),
                          owned: libraryItem.owned,
                          listenedAt:
                              libraryItem.listenedAt?.toISOString() ?? null,
                          updatedAt: libraryItem.updatedAt.toISOString(),
                      }
                    : null,
                mainReview: mainReview
                    ? {
                          id: mainReview.id,
                          rating: ratingFromDb(mainReview.rating)!,
                          body: mainReview.body,
                          tags: mainReview.tags,
                          createdAt: mainReview.createdAt.toISOString(),
                          updatedAt: mainReview.updatedAt.toISOString(),
                      }
                    : null,
            };
        },
        {
            auth: true,
            params: t.Object({ mbid: t.String() }),
        },
    )

    .get(
        "/me/track-ratings/release-groups/:mbid",
        async ({ params: { mbid }, user, status }) => {
            const rg = await albumByRef(mbid);
            if (!rg) return status(404, { error: "release group not found" });

            const appearances = db
                .select({ id: releaseTrack.recordingId })
                .from(releaseTrack)
                .innerJoin(
                    releaseMedium,
                    eq(releaseTrack.mediumId, releaseMedium.id),
                )
                .innerJoin(release, eq(releaseMedium.releaseId, release.id))
                .where(eq(release.releaseGroupId, rg.id));
            const rows = await db
                .select()
                .from(userTrackRating)
                .where(
                    and(
                        eq(userTrackRating.userId, user.id),
                        inArray(userTrackRating.recordingId, appearances),
                    ),
                );
            return { ratings: rows.map(serializeTrackRating) };
        },
        {
            auth: true,
            params: t.Object({ mbid: t.String() }),
        },
    )

    .put(
        "/me/track-ratings/:recordingMbid",
        async ({ params: { recordingMbid }, body, user, status }) => {
            if (!UUID_RE.test(recordingMbid)) {
                return status(400, { error: "invalid recording mbid" });
            }

            const track = await resolveRecording(recordingMbid);
            if (!track) return status(404, { error: "recording not found" });

            const rating = ratingToDb(body.rating);
            if (rating === null) {
                return status(400, {
                    error: "rating must be between 0.0 and 10.0",
                });
            }

            const now = new Date();
            const [trackRating] = await db
                .insert(userTrackRating)
                .values({
                    userId: user.id,
                    recordingId: track.id,
                    rating,
                    updatedAt: now,
                })
                .onConflictDoUpdate({
                    target: [
                        userTrackRating.userId,
                        userTrackRating.recordingId,
                    ],
                    set: { rating, updatedAt: now },
                })
                .returning({
                    recordingId: userTrackRating.recordingId,
                    recordingMbid: userTrackRating.recordingMbid,
                    rating: userTrackRating.rating,
                    updatedAt: userTrackRating.updatedAt,
                });

            return {
                ok: true,
                trackRating: serializeTrackRating(trackRating!),
            };
        },
        {
            auth: true,
            params: t.Object({ recordingMbid: t.String() }),
            body: t.Object({ rating: t.Number() }),
        },
    )

    .delete(
        "/me/track-ratings/:recordingMbid",
        async ({ params: { recordingMbid }, user, status }) => {
            if (!UUID_RE.test(recordingMbid))
                return status(400, { error: "invalid recording mbid" });

            const track = await resolveRecording(recordingMbid);
            if (!track) return status(404, { error: "recording not found" });
            await db
                .delete(userTrackRating)
                .where(
                    and(
                        eq(userTrackRating.userId, user.id),
                        eq(userTrackRating.recordingId, track.id),
                    ),
                );

            return { ok: true };
        },
        {
            auth: true,
            params: t.Object({ recordingMbid: t.String() }),
        },
    )

    .patch(
        "/me/activity/:id",
        async ({ params, user, body, status }) => {
            if (
                !UUID_RE.test(params.id) ||
                !(await setHidden(user.id, params.id, body.hidden))
            )
                return status(404, { error: "Activity unavailable" });
            return { ok: true };
        },
        { auth: true, body: t.Object({ hidden: t.Boolean() }) },
    )
    .get(
        "/me/:kind/:id/removal",
        async ({ user, params, status }) => {
            if (!UUID_RE.test(params.id))
                return status(400, { error: "invalid id" });
            return (
                (await removal(user.id, params.kind, params.id)) ??
                status(404, { error: "Unavailable" })
            );
        },
        {
            auth: true,
            params: t.Object({
                kind: t.Union([t.Literal("reviews"), t.Literal("activity")]),
                id: t.String(),
            }),
        },
    )
    .delete(
        "/me/:kind/:id",
        async ({ user, params, query, status }) => {
            if (!UUID_RE.test(params.id))
                return status(400, { error: "invalid id" });
            const result = await removal(
                user.id,
                params.kind,
                params.id,
                query.confirm,
            );
            if (result === "changed")
                return status(409, {
                    error: "Check the latest interaction counts.",
                });
            return result ?? status(404, { error: "Unavailable" });
        },
        {
            auth: true,
            params: t.Object({
                kind: t.Union([t.Literal("reviews"), t.Literal("activity")]),
                id: t.String(),
            }),
            query: t.Object({
                confirm: t.String({ minLength: 64, maxLength: 64 }),
            }),
        },
    )
    .put(
        "/me/library/release-groups/:mbid",
        async ({ params: { mbid }, body, user, status }) => {
            const rg = await albumByRef(mbid);
            if (!rg) return status(404, { error: "release group not found" });

            const rating =
                body.rating === undefined || body.rating === null
                    ? body.rating
                    : ratingToDb(body.rating);
            if (rating === null && body.rating !== null) {
                return status(400, {
                    error: "rating must be between 0.0 and 10.0",
                });
            }

            const date = body.listenedAt
                ? diaryDate(body.listenedAt)
                : body.revisited
                  ? new Date()
                  : undefined;
            if (date === null || (body.logId && !UUID_RE.test(body.logId)))
                return status(400, { error: "Invalid listen" });
            const item = await db.transaction((tx) =>
                saveEntry(tx, user.id, rg.id, {
                    rating,
                    date,
                    logId: body.logId,
                    favorite:
                        body.favorite ??
                        (body.status === "loved" ? true : undefined),
                    heard:
                        body.heard ??
                        (body.status === "listened" ? true : undefined),
                    wanted:
                        body.wanted ??
                        (body.status === "backlog" ||
                        body.status === "listening"
                            ? true
                            : undefined),
                    archived:
                        body.archived ??
                        (body.status === "shelved" ? true : undefined),
                    copyEditions: body.copyEditions,
                    copies:
                        body.copies ??
                        (body.owned === undefined
                            ? undefined
                            : body.owned
                              ? { other: 1 }
                              : {}),
                }),
            );
            if (!item)
                return status(409, {
                    error: body.copyEditions
                        ? "Check copy counts and editions."
                        : "Check ratings, reviews and diary entries first.",
                });
            return {
                ok: true,
                libraryItemId: item.id,
                listenInserted: item.listenInserted,
            };
        },
        {
            auth: true,
            params: t.Object({ mbid: t.String() }),
            body: t.Object({
                favorite: t.Optional(t.Boolean()),
                heard: t.Optional(t.Boolean()),
                wanted: t.Optional(t.Boolean()),
                archived: t.Optional(t.Boolean()),
                copyEditions: t.Optional(
                    t.Object(
                        {
                            vinyl: editionIds,
                            cd: editionIds,
                            cassette: editionIds,
                        },
                        { additionalProperties: false },
                    ),
                ),
                copies: t.Optional(
                    t.Object(
                        {
                            vinyl: t.Integer({ minimum: 0, maximum: 999 }),
                            cd: t.Integer({ minimum: 0, maximum: 999 }),
                            cassette: t.Integer({ minimum: 0, maximum: 999 }),
                            digital: t.Integer({ minimum: 0, maximum: 999 }),
                            other: t.Integer({ minimum: 0, maximum: 999 }),
                        },
                        { additionalProperties: false },
                    ),
                ),
                logId: t.Optional(t.String()),
                status: t.Optional(
                    t.Union(LIBRARY_STATUSES.map((value) => t.Literal(value))),
                ),
                rating: t.Optional(t.Union([t.Number(), t.Null()])),
                owned: t.Optional(t.Boolean()),
                listenedAt: t.Optional(t.Union([t.String(), t.Null()])),
                revisited: t.Optional(t.Boolean()),
            }),
        },
    )

    .post(
        "/me/reviews/release-groups/:mbid",
        async ({ params: { mbid }, body, user, status }) => {
            const rg = await albumByRef(mbid);
            if (!rg) return status(404, { error: "release group not found" });

            const fields = reviewFields(
                body.rating,
                body.body,
                body.tags ?? [],
            );
            if ("error" in fields) return status(400, fields);
            const date = body.listenedAt
                ? diaryDate(body.listenedAt)
                : undefined;
            if (date === null)
                return status(400, { error: "Invalid listen date" });
            const review = await createReview(user.id, rg.id, {
                requestId: body.requestId,
                rating: fields.rating * 10,
                date,
                body: fields.body,
                tags: fields.tags,
            });
            if (!review)
                return status(409, {
                    error: "This submission has already changed. Check your saved review.",
                });
            return {
                id: review.id,
                listenInserted: review.listenInserted,
                rating: ratingFromDb(review.rating)!,
                body: review.body,
                tags: review.tags,
                isMain: review.isMain,
                createdAt: review.createdAt.toISOString(),
                updatedAt: review.updatedAt.toISOString(),
                releaseGroup: serializeReleaseGroup(rg),
            };
        },
        {
            auth: true,
            params: t.Object({ mbid: t.String() }),
            body: t.Object({
                rating: t.Number(),
                body: t.String(),
                tags: t.Optional(t.Array(t.String())),
                listenedAt: t.Optional(t.String()),
                requestId: t.Optional(t.String({ format: "uuid" })),
            }),
        },
    )

    .patch(
        "/me/reviews/:id",
        async ({ params: { id }, body, user, status }) => {
            if (!UUID_RE.test(id)) return status(400, { error: "invalid id" });

            const [existing] = await db
                .select({
                    review: userReview,
                    releaseGroup,
                    artistMbid: artist.id,
                })
                .from(userReview)
                .innerJoin(
                    releaseGroup,
                    eq(userReview.releaseGroupId, releaseGroup.id),
                )
                .innerJoin(artist, eq(releaseGroup.artistId, artist.id))
                .where(
                    and(eq(userReview.id, id), eq(userReview.userId, user.id)),
                )
                .limit(1);

            if (!existing) return status(404, { error: "review not found" });

            const fields = reviewFields(
                body.rating ?? existing.review.rating / 10,
                body.body ?? existing.review.body,
                body.tags ?? existing.review.tags,
            );
            if ("error" in fields) return status(400, fields);
            const updated = await editReview(user.id, existing.review, {
                ...fields,
                rating: fields.rating * 10,
            });
            if (!updated) return status(404, { error: "review not found" });

            return {
                id: updated.id,
                rating: ratingFromDb(updated.rating)!,
                body: updated.body,
                tags: updated.tags,
                isMain: updated.isMain,
                createdAt: updated.createdAt.toISOString(),
                updatedAt: updated.updatedAt.toISOString(),
                releaseGroup: serializeReleaseGroup({
                    ...existing.releaseGroup,
                    artistMbid: existing.artistMbid,
                }),
            };
        },
        {
            auth: true,
            params: t.Object({ id: t.String() }),
            body: t.Partial(
                t.Object({
                    rating: t.Number(),
                    body: t.String(),
                    tags: t.Array(t.String()),
                }),
            ),
        },
    )

    .patch(
        "/me",
        async ({ body, user, status }) => {
            if (
                body.pinCaptions &&
                body.pinCaptions.length !== body.pinnedReleaseGroupIds?.length
            )
                return status(400, {
                    error: "Match each caption to a pinned album.",
                });
            if (body.pinnedReleaseGroupIds) {
                if (
                    new Set(body.pinnedReleaseGroupIds).size !==
                    body.pinnedReleaseGroupIds.length
                )
                    return status(400, { error: "Duplicate pins" });
                if (body.pinnedReleaseGroupIds.length > MAX_PINNED_ALBUMS) {
                    return status(400, {
                        error: `at most ${MAX_PINNED_ALBUMS} pinned albums`,
                    });
                }
                for (const id of body.pinnedReleaseGroupIds) {
                    if (!UUID_RE.test(id)) {
                        return status(400, {
                            error: "invalid release group id",
                        });
                    }
                }
                const albums = await Promise.all(
                    body.pinnedReleaseGroupIds.map(resolveAlbum),
                );
                if (albums.some((a) => !a))
                    return status(400, {
                        error: "pinned albums must exist in the catalog",
                    });
                const ids = albums.map((a) => a!.id);
                if (new Set(ids).size !== ids.length)
                    return status(400, { error: "Duplicate pins" });
                body.pinnedReleaseGroupIds = ids;
            }

            const updates: Partial<typeof userProfileTable.$inferInsert> = {};
            if (body.bio !== undefined) updates.bio = body.bio;
            if (body.location !== undefined) updates.location = body.location;
            if (body.isPrivate !== undefined)
                updates.isPrivate = body.isPrivate;
            if (body.pinnedReleaseGroupIds !== undefined) {
                updates.pinnedReleaseGroupIds = body.pinnedReleaseGroupIds;
                const captions = body.pinCaptions;
                if (captions) {
                    updates.pinCaptions = Object.fromEntries(
                        body.pinnedReleaseGroupIds
                            .map((id, i) => [id, captions[i]!.trim()])
                            .filter(([, text]) => text),
                    );
                }
            }

            if (Object.keys(updates).length === 0) return { ok: true };

            await updateProfile(user.id, updates);

            return { ok: true };
        },
        {
            auth: true,
            body: t.Partial(
                t.Object({
                    bio: t.Union([t.String(), t.Null()]),
                    location: t.Union([t.String(), t.Null()]),
                    isPrivate: t.Boolean(),
                    pinnedReleaseGroupIds: t.Array(t.String()),
                    pinCaptions: t.Array(t.String({ maxLength: 160 }), {
                        maxItems: MAX_PINNED_ALBUMS,
                    }),
                }),
            ),
        },
    );

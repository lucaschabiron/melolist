import {
    APIError,
    createAuthEndpoint,
    getSessionFromCtx,
} from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import {
    artist,
    db,
    diaryEntry,
    preview,
    releaseGroup,
    sql,
    user,
    userActivity,
    userFollow,
    userLibraryItem,
    userProfileTable,
    userReview,
} from "@melolist/db";
import { albums } from "./demo-albums";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const friends = [
    {
        handle: "mina_demo",
        index: 3,
        review: "The bass on Smooth Operator made me pick up the record. I stayed for the saxophone.",
    },
    {
        handle: "elio_demo",
        index: 4,
        review: "Digital Love still feels like riding the last train home with friends.",
    },
];

async function seedCatalog(tx: Tx) {
    for (const a of albums) {
        await tx
            .insert(artist)
            .values({ musicbrainzId: a.artistId, name: a.artist })
            .onConflictDoNothing();
        await tx.execute(sql`INSERT INTO release_group(musicbrainz_id,title,artist_id,primary_artist_credit,first_release_date,cover_art_url,release_type)
    SELECT ${a.albumId},${a.title},id,${a.artist},${a.date},${a.cover},'album' FROM artist WHERE musicbrainz_id=${a.artistId}
    ON CONFLICT(musicbrainz_id) DO NOTHING`);
    }
}
async function review(
    tx: Tx,
    userId: string,
    releaseGroupId: string,
    rating: number,
    body: string,
    createdAt: Date,
) {
    const [row] = await tx
        .insert(userReview)
        .values({ userId, releaseGroupId, rating, body, createdAt })
        .returning({ id: userReview.id });
    await tx
        .insert(userActivity)
        .values({
            userId,
            releaseGroupId,
            rating,
            reviewId: row!.id,
            type: "reviewed",
            createdAt,
        });
}
const ago = (hours: number) => new Date(Date.now() - hours * 3600000);
function identity(username: string) {
    return {
        id: crypto.randomUUID(),
        username,
        name: username,
        displayUsername: username,
        email: username + "@preview.invalid",
        emailVerified: true,
    };
}

// Only called by the PR-only endpoint. The transaction creates a new, private
// visitor. Only the two fictional friends and the catalog are shared.
export async function provisionDemo(tx: Tx) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(18720333)`);
    const {
        rows: [state],
    } = await tx.execute<{
        foreign_users: boolean;
        recent: number;
        total: number;
    }>(sql`
  SELECT count(*) FILTER(WHERE email NOT LIKE '%@preview.invalid')>0 AS foreign_users,
  count(*) FILTER(WHERE created_at>now()-interval '1 minute')::int AS recent,count(*)::int AS total FROM "user"`);
    if (!state || state.foreign_users) throw new APIError("FORBIDDEN");
    if (state.recent >= 12 || state.total >= 250)
        throw new APIError("TOO_MANY_REQUESTS");

    const getAlbums = () =>
        tx
            .select({ id: releaseGroup.id, mbid: releaseGroup.musicbrainzId })
            .from(releaseGroup)
            .where(
                sql`${releaseGroup.musicbrainzId}=ANY(${sql.param(albums.map((a) => a.albumId))}::uuid[])`,
            );
    let rows = await getAlbums();
    if (rows.length !== albums.length) {
        await seedCatalog(tx);
        rows = await getAlbums();
    }
    const ids = albums.map((a) => rows.find((r) => r.mbid === a.albumId)!.id);
    const [visitor] = await tx
        .insert(user)
        .values(
            identity(
                "listener_" + crypto.randomUUID().slice(0, 10).replace("-", ""),
            ),
        )
        .returning();
    if (!visitor) throw new APIError("INTERNAL_SERVER_ERROR");
    await tx
        .insert(userProfileTable)
        .values({
            userId: visitor.id,
            isPrivate: true,
            bio: "Collecting records for slow Sundays.",
            pinnedAlbumIds: ids.slice(0, 4),
            pinnedReleaseGroupIds: ids.slice(0, 4),
        });
    const ratings = [95, 92, 88, 84, 91, 78, 87, 89, 94, 83];
    await tx.insert(userLibraryItem).values(
        ids.map((releaseGroupId, i) => ({
            userId: visitor.id,
            releaseGroupId,
            heard: i < 10,
            rating: ratings[i] ?? null,
            favorite: i === 0 || i === 4,
            wanted: i === 11,
            status: i < 10 ? ("listened" as const) : ("backlog" as const),
            listenedAt: i < 10 ? ago(6 + i * 72) : null,
            updatedAt: ago(6 + i * 72),
            createdAt: ago(7 + i * 72),
        })),
    );
    await tx
        .insert(diaryEntry)
        .values(
            ids
                .slice(0, 10)
                .map((releaseGroupId, i) => ({
                    userId: visitor.id,
                    releaseGroupId,
                    at: ago(6 + i * 72),
                })),
        );
    await review(
        tx,
        visitor.id,
        ids[0]!,
        95,
        "The pause before the drums come in on Roads gets me every time.",
        ago(5),
    );
    await review(
        tx,
        visitor.id,
        ids[1]!,
        92,
        "I keep coming back to the guitars on Weird Fishes and the quiet finish of Videotape.",
        ago(77),
    );
    for (const { handle, index, review: body } of friends) {
        const [fresh] = await tx
            .insert(user)
            .values(identity(handle))
            .onConflictDoNothing()
            .returning();
        const friend =
            fresh ??
            (
                await tx
                    .select()
                    .from(user)
                    .where(sql`${user.email}=${handle + "@preview.invalid"}`)
            )[0];
        if (!friend) throw new APIError("INTERNAL_SERVER_ERROR");
        if (fresh) {
            await tx.insert(userProfileTable).values({ userId: friend.id });
            await tx
                .insert(userLibraryItem)
                .values(
                    ids
                        .slice(0, 7)
                        .map((releaseGroupId, i) => ({
                            userId: friend.id,
                            releaseGroupId,
                            heard: true,
                            rating: i === index ? 90 : ratings[i]! - index,
                            listenedAt: ago(12 + i * 48),
                        })),
                );
            await review(tx, friend.id, ids[index]!, 90, body, ago(index - 2));
        }
        await tx
            .insert(userFollow)
            .values({ followerId: visitor.id, followingId: friend.id });
    }
    return visitor;
}

export const demoPlugin = {
    id: "pr-demo",
    endpoints: {
        demoSession: createAuthEndpoint(
            "/demo",
            { method: "POST" },
            async (ctx) => {
                if (!preview || ctx.request?.headers.get("origin") !== preview)
                    throw new APIError("FORBIDDEN");
                if (await getSessionFromCtx(ctx)) return ctx.json({ ok: true });
                const visitor = await db.transaction(provisionDemo);
                const session = await ctx.context.internalAdapter.createSession(
                    visitor.id,
                );
                if (!session) throw new APIError("INTERNAL_SERVER_ERROR");
                await setSessionCookie(ctx, { session, user: visitor });
                return ctx.json({ ok: true });
            },
        ),
    },
} as const;

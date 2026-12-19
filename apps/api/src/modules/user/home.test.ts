import { test, expect } from "bun:test";
import { mixPicks, parseCursor } from "./home";

test("recommendations spread the first slots across artists and never repeat an album", () => {
    const record = (mbid: string, artist: string) => ({
        mbid,
        artist,
        title: mbid,
        year: null,
        image: null,
        familiar: true,
    });
    const a = record("a", "One"),
        b = record("b", "One"),
        c = record("c", "Two");
    expect(mixPicks([a, b, a, c, b])).toEqual([a, c, b]);
    expect(
        mixPicks(
            Array.from({ length: 20 }, (_, i) => record(String(i), "One")),
        ),
    ).toHaveLength(12);
});
test("feed cursors keep microseconds and reject invalid dates or ids", () => {
    const id = crypto.randomUUID();
    const at = "2026-03-01T04:05:06.000123Z";
    expect(parseCursor(at + "_" + id)).toEqual({ at, id });
    expect(parseCursor(at + "_no")).toBeNull();
    expect(parseCursor("2026-02-31T04:05:06.000123Z_" + id)).toBeNull();
});

const testUrl = process.env.TEST_DATABASE_URL;
const isolated =
    !!testUrl &&
    testUrl === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(testUrl).hostname);
test.skipIf(!isolated)(
    "visibility, grouping, public charts and pagination reflect current follower access",
    async () => {
        const {
            db,
            user,
            userFollow,
            userActivity,
            releaseGroup,
            artist,
            userReview,
            userLibraryItem,
            eq,
            inArray,
        } = await import("@melolist/db");
        const { feed, discover } = await import("./home");
        const { updateProfile, sharedRatings, shelfPicks } =
            await import("./social");
        const seed = crypto.randomUUID().slice(0, 8);
        const viewer = "home_" + seed,
            listener = "friend_" + seed;
        const users = [viewer, listener];
        const artistId = crypto.randomUUID();
        const groups = Array.from({ length: 14 }, (_, i) => ({
            id: crypto.randomUUID(),
            musicbrainzId: crypto.randomUUID(),
            artistId,
            primaryArtistCredit: seed,
            title: seed + " " + i,
        }));
        const first = groups[0]!;
        try {
            await db.insert(user).values(
                users.map((id) => ({
                    id,
                    username: id,
                    email: id + "@example.test",
                    name: "Test listener",
                    emailVerified: true,
                })),
            );
            await db.insert(artist).values({ id: artistId, name: seed });
            await db.insert(releaseGroup).values(groups);
            const { publicPage } = await import("../catalog/public");
            await updateProfile(listener, {
                isPrivate: true,
                pinnedReleaseGroupIds: [first.id, groups[1]!.id],
                pinCaptions: { [first.id]: "For the drums." },
            });
            expect(await publicPage("listener", listener)).toBeNull();
            await db.insert(userFollow).values({
                followerId: viewer,
                followingId: listener,
                pending: true,
            });
            await db.insert(userLibraryItem).values({
                userId: listener,
                releaseGroupId: first.id,
                status: "loved",
            });
            const createdAt = new Date();
            await db.insert(userActivity).values(
                groups.map((g) => ({
                    type: "listened" as const,
                    createdAt,
                    userId: listener,
                    releaseGroupId: g.id,
                })),
            );
            const [review] = await db
                .insert(userReview)
                .values({
                    userId: listener,
                    releaseGroupId: first.id,
                    rating: 0,
                    body: "Edited review",
                })
                .returning();
            await db.insert(userActivity).values({
                userId: listener,
                releaseGroupId: first.id,
                reviewId: review!.id,
                type: "reviewed",
                rating: 80,
                createdAt,
            });
            expect((await feed(viewer, "auto")).scope).toBe("community");
            expect((await feed(viewer, "following")).items).toHaveLength(0);
            await db
                .update(userFollow)
                .set({ pending: false })
                .where(eq(userFollow.followerId, viewer));
            const page = await feed(viewer, "auto");
            expect(page.scope).toBe("following");
            expect(page.items).toHaveLength(12);
            const rest = await feed(
                viewer,
                "following",
                false,
                parseCursor(page.next!)!,
            );
            expect(rest.next).toBeNull();
            expect(
                new Set([...page.items, ...rest.items].map((i) => i.mbid)).size,
            ).toBe(14);
            const reviews = await feed(viewer, "following", true);
            expect(reviews.items).toHaveLength(1);
            expect(reviews.items[0]).toMatchObject({
                kind: "reviewed",
                rating: 0,
                body: "Edited review",
                handle: listener,
            });
            expect(
                (await feed(viewer, "community", true)).items.some(
                    (i) => i.handle === listener,
                ),
            ).toBe(false);
            const visible = await discover(viewer);
            expect(
                visible.charts.some((c) => groups.some((g) => g.id === c.mbid)),
            ).toBe(false);
            expect(visible.people.some((p) => p.handle === listener)).toBe(
                false,
            );
            await db
                .delete(userFollow)
                .where(eq(userFollow.followerId, viewer));
            expect((await feed(viewer, "following")).items).toHaveLength(0);
            await updateProfile(listener, {
                isPrivate: false,
                pinnedReleaseGroupIds: [groups[1]!.id, first.id],
            });
            expect(await publicPage("listener", listener)).toMatchObject({
                albums: [
                    { id: groups[1]!.id, caption: null },
                    { id: first.id, caption: "For the drums." },
                ],
            });
            expect(
                (await feed(viewer, "community", true)).items.some(
                    (i) => i.handle === listener,
                ),
            ).toBe(true);
            await db
                .delete(userActivity)
                .where(eq(userActivity.userId, listener));
            expect(
                (await feed(viewer, "community", true)).items.some(
                    (i) => i.handle === listener,
                ),
            ).toBe(false);

            const albums = groups.slice(1, 9);
            await db.insert(userLibraryItem).values(
                albums.flatMap((album, i) =>
                    users.map((userId) => ({
                        userId,
                        heard: true,
                        releaseGroupId: album.id,
                        rating: userId === viewer ? 90 : 90 - i * 10,
                        archived: i === 7 && userId === listener,
                    })),
                ),
            );
            const common = await sharedRatings(listener, viewer);
            expect(common).toMatchObject({
                total: 7,
                more: true,
                sort: "closest",
            });
            expect(common.items[0]).toMatchObject({ mine: 9, theirs: 9 });
            const pick = groups[9]!.id;
            await db.insert(userLibraryItem).values([
                {
                    userId: listener,
                    releaseGroupId: pick,
                    heard: true,
                    rating: 98,
                },
                {
                    userId: listener,
                    releaseGroupId: groups[10]!.id,
                    heard: true,
                    rating: 100,
                },
                {
                    userId: viewer,
                    releaseGroupId: groups[10]!.id,
                    wanted: true,
                },
                {
                    userId: listener,
                    releaseGroupId: groups[11]!.id,
                    heard: true,
                    rating: 100,
                    archived: true,
                },
            ]);
            expect(await shelfPicks(listener, viewer)).toMatchObject([
                { mbid: pick, rating: 9.8 },
            ]);
            await updateProfile(listener, { isPrivate: true });
            expect(await shelfPicks(listener, viewer)).toEqual([]);
            const secondPage = await sharedRatings(
                listener,
                viewer,
                "closest",
                1,
            );
            expect(secondPage.more).toBeFalse();
            expect(secondPage.items.map((r) => r.theirs)).toEqual([4, 3]);
            expect(
                (await sharedRatings(listener, viewer, "furthest")).items[0],
            ).toMatchObject({ mine: 9, theirs: 3 });
        } finally {
            await db.delete(user).where(inArray(user.id, users));
            await db
                .delete(releaseGroup)
                .where(eq(releaseGroup.artistId, artistId));
            await db.delete(artist).where(eq(artist.id, artistId));
        }
    },
);

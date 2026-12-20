import { test, expect } from "bun:test";
import { parseCursor } from "./home";
import { mixPicks } from "./recommendations";

test("recommendations spread the first slots across artists and never repeat an album", () => {
    const record = (mbid: string, artist: string) => ({
        mbid,
        artist,
        title: mbid,
        year: null,
        image: null,
        familiar: true,
        artistId: artist,
        reason: "artist" as const,
        genre: null,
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
        const { sharedRatings } = await import("./profile-reads");
        const { updateProfile, shelfPicks } = await import("./social");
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
            const listenerPage = await publicPage("listener", listener);
            expect(listenerPage).toMatchObject({
                albums: [{ id: groups[1]!.id }, { id: first.id }],
            });
            expect(JSON.stringify(listenerPage)).not.toContain(
                "For the drums.",
            );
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
            expect(common?.items[0]).toMatchObject({ mine: 9, theirs: 9 });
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
            expect(await sharedRatings(listener, viewer)).toBeNull();
            await db.insert(userFollow).values({
                followerId: viewer,
                followingId: listener,
                pending: false,
            });
            const secondPage = await sharedRatings(
                listener,
                viewer,
                "closest",
                1,
            );
            expect(secondPage?.more).toBeFalse();
            expect(secondPage?.items.map((r) => r.theirs)).toEqual([4, 3]);
            expect(
                (await sharedRatings(listener, viewer, "furthest"))?.items[0],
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

test("every page reserves two discoveries even when familiar artists dominate", () => {
    const pool = Array.from({ length: 24 }, (_, i) => ({
        mbid: String(i),
        artistId: String(i),
        artist: "Same name",
        title: String(i),
        image: null,
        year: null,
        familiar: i < 18,
        genre: null,
        reason: i < 18 ? ("artist" as const) : ("explore" as const),
    }));
    const result = mixPicks(pool);
    for (const offset of [0, 4, 8]) {
        expect(
            result.slice(offset, offset + 4).filter((r) => !r.familiar),
        ).toHaveLength(2);
    }
    expect(new Set(result.map((r) => r.artistId)).size).toBe(12);
    expect(
        mixPicks(pool.slice(0, 19))
            .slice(0, 4)
            .map((r) => r.mbid),
    ).toEqual(["0", "1", "18", "2"]);
    expect(mixPicks(pool.slice(18))).toHaveLength(6);
});

test.skipIf(!isolated)(
    "taste stays private, favors matching genres and excludes saved, pinned and unreleased albums",
    async () => {
        const {
            db,
            sql,
            user,
            artist,
            releaseGroup,
            userLibraryItem,
            userProfileTable,
            favoriteArtist,
            inArray,
            eq,
        } = await import("@melolist/db");
        const { recommendations } = await import("./recommendations");
        const viewer = crypto.randomUUID();
        const artists = Array.from({ length: 10 }, () => ({
            id: crypto.randomUUID(),
            name: crypto.randomUUID(),
        }));
        const groups = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3].map(
            (n, i) => ({
                id: crypto.randomUUID(),
                artistId: artists[n]!.id,
                primaryArtistCredit: artists[n]!.name,
                title: "Studio " + i,
                releaseType: "album" as const,
                firstReleaseDate: i === 9 ? "2999-01-01" : "2001-01-01",
                coverArtUrl: "https://example.test/cover.jpg",
            }),
        );
        const id = (i: number) => groups[i]!.id;
        const tag = "genre-" + viewer;
        try {
            await db.insert(user).values({
                id: viewer,
                name: "Listener",
                email: viewer + "@example.test",
            });
            await db.insert(artist).values(artists);
            await db.insert(releaseGroup).values(groups);
            await db.insert(userProfileTable).values({
                userId: viewer,
                pinnedReleaseGroupIds: [id(0)],
                isPrivate: true,
            });
            await db
                .insert(favoriteArtist)
                .values({ userId: viewer, artistId: artists[4]!.id });
            await db.insert(userLibraryItem).values([
                {
                    userId: viewer,
                    releaseGroupId: id(1),
                    heard: true,
                    rating: 0,
                },
                { userId: viewer, releaseGroupId: id(2), wanted: true },
                {
                    userId: viewer,
                    releaseGroupId: id(3),
                    archived: true,
                    favorite: true,
                },
                { userId: viewer, releaseGroupId: id(5), owned: true },
                {
                    userId: viewer,
                    releaseGroupId: id(6),
                    heard: true,
                    rating: 95,
                },
            ]);
            for (const i of [0, 6, 7, 9])
                await db.execute(
                    sql`INSERT INTO catalog_album_metadata(album_id,genres) VALUES(${id(i)},ARRAY[${tag}]::text[])`,
                );
            const picks = await recommendations(viewer);
            expect(await recommendations(viewer)).toEqual(picks);
            const pick = (i: number) => picks.find((p) => p.mbid === id(i));
            for (const i of [0, 1, 2, 3, 5, 6, 9, 11])
                expect(pick(i)).toBeUndefined();
            expect(pick(7)).toMatchObject({
                reason: "genre",
                genre: tag,
                familiar: false,
            });
            expect(picks.slice(0, 4)).toContainEqual(pick(7)!);
            expect(pick(4)).toMatchObject({ reason: "artist", familiar: true });
            expect(pick(10)).toMatchObject({
                reason: "artist",
                familiar: true,
            });
            for (const i of [12, 13])
                expect(pick(i)).toMatchObject({
                    reason: "explore",
                    familiar: true,
                });
            const cold = await recommendations(crypto.randomUUID());
            expect(cold.length).toBeGreaterThan(0);
            expect(
                cold.every((p) => !p.familiar && p.genre === null),
            ).toBeTrue();
        } finally {
            await db.delete(user).where(eq(user.id, viewer));
            await db.delete(artist).where(
                inArray(
                    artist.id,
                    artists.map((a) => a.id),
                ),
            );
        }
    },
);

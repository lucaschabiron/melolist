import { expect, test } from "bun:test";

const testUrl = process.env.TEST_DATABASE_URL;
const isolated =
    !!testUrl &&
    testUrl === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(testUrl).hostname);

test.skipIf(!isolated)(
    "follows are unique, removable and respect changes in profile visibility",
    async () => {
        const { db, user, inArray } = await import("@melolist/db");
        const {
            follow,
            unfollow,
            listConnections,
            socialSummary,
            manageFollower,
            updateProfile,
            requestCount,
        } = await import("./social");
        const suffix = crypto.randomUUID().slice(0, 8);
        const viewer = "viewer_" + suffix,
            target = "target_" + suffix,
            pending = "pending_" + suffix;
        const ids = [viewer, target, pending];
        await db.insert(user).values(
            ids.map((id) => ({
                id,
                username: id,
                email: id + "@example.test",
                name: "Internal name",
                emailVerified: id !== pending,
            })),
        );
        try {
            expect(await follow(viewer, viewer)).toBeUndefined();
            expect(await follow(pending, viewer)).toBeUndefined();
            await Promise.all([follow(target, viewer), follow(target, viewer)]);
            expect(await socialSummary(target, viewer)).toEqual({
                followers: 1,
                following: 0,
                isFollowing: true,
                followsYou: false,
            });
            expect(await socialSummary(viewer, target)).toMatchObject({
                following: 1,
                followsYou: true,
            });
            expect(
                await listConnections(target, "followers", 10, 0, viewer),
            ).toEqual({
                items: [{ handle: viewer, bio: null, imageUrl: null }],
                hasMore: false,
            });
            await updateProfile(target, { isPrivate: true, bio: "hidden" });
            expect(await follow(target, viewer)).toEqual({ pending: false });
            expect((await socialSummary(viewer, target)).following).toBe(0);
            expect(
                (await listConnections(viewer, "following", 10, 0, viewer))
                    .items,
            ).toEqual([{ handle: target, bio: null, imageUrl: null }]);
            const followers = () =>
                listConnections(target, "followers", 10, 0, target);
            const requests = () =>
                listConnections(target, "requests", 10, 0, target);
            const original = (await followers()).items[0]!.connectionId!;
            expect(await manageFollower(target, original, "remove")).toBe(true);
            expect(await follow(target, viewer)).toEqual({ pending: true });
            expect(await follow(target, viewer)).toEqual({ pending: true });
            expect(await requestCount(target)).toBe(1);
            expect((await followers()).items).toEqual([]);
            expect((await socialSummary(target, viewer)).isFollowing).toBe(
                false,
            );
            expect((await socialSummary(viewer, target)).followsYou).toBe(
                false,
            );
            expect(
                (await listConnections(target, "requests", 10, 0, viewer))
                    .items,
            ).toEqual([]);
            const first = (await requests()).items[0]!.connectionId!;
            expect(await manageFollower(viewer, first, "accept")).toBe(false);
            await unfollow(target, viewer);
            await unfollow(target, viewer);
            expect(await requestCount(target)).toBe(0);
            await follow(target, viewer);
            expect(await manageFollower(target, first, "accept")).toBe(false);
            const second = (await requests()).items[0]!.connectionId!;
            expect(await manageFollower(target, second, "decline")).toBe(true);
            expect(await requestCount(target)).toBe(0);
            await follow(target, viewer);
            const third = (await requests()).items[0]!.connectionId!;
            expect(await manageFollower(target, third, "accept")).toBe(true);
            expect(await manageFollower(target, third, "decline")).toBe(false);
            expect((await socialSummary(target, viewer)).isFollowing).toBe(
                true,
            );
            expect(await requestCount(target)).toBe(0);
            await unfollow(target, viewer);
            await follow(target, viewer);
            await updateProfile(target, { isPrivate: false });
            expect((await socialSummary(target, viewer)).isFollowing).toBe(
                true,
            );
            expect(await requestCount(target)).toBe(0);
        } finally {
            await db.delete(user).where(inArray(user.id, ids));
        }
    },
);

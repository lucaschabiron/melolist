import { expect, test } from "bun:test";

const testUrl = process.env.TEST_DATABASE_URL;
const isolated =
    !!testUrl &&
    testUrl === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(testUrl).hostname);

test.skipIf(!isolated)(
    "follows are unique, removable and respect changes in profile visibility",
    async () => {
        const { db, user, userProfileTable, inArray, eq } =
            await import("@melolist/db");
        const { follow, unfollow, listConnections, socialSummary } =
            await import("./social");
        const suffix = crypto.randomUUID().slice(0, 8);
        const viewer = "viewer_" + suffix,
            target = "target_" + suffix,
            pending = "pending_" + suffix;
        const ids = [viewer, target, pending];
        await db
            .insert(user)
            .values(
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
            expect(await listConnections(target, "followers", 10, 0)).toEqual({
                items: [{ handle: viewer, bio: null, imageUrl: null }],
                hasMore: false,
            });
            await db
                .insert(userProfileTable)
                .values({ userId: target, isPrivate: true });
            expect(await follow(target, viewer)).toBeUndefined();
            expect((await socialSummary(viewer, viewer)).following).toBe(0);
            expect(
                (await listConnections(viewer, "following", 10, 0)).items,
            ).toEqual([]);
            await unfollow(target, viewer);
            await unfollow(target, viewer);
            await db
                .update(userProfileTable)
                .set({ isPrivate: false })
                .where(eq(userProfileTable.userId, target));
            expect((await socialSummary(target, viewer)).isFollowing).toBe(
                false,
            );
        } finally {
            await db.delete(user).where(inArray(user.id, ids));
        }
    },
);

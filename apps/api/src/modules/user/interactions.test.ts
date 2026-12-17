import { test, expect } from "bun:test";
import { feed, parseCursor } from "./home";
import { comments, postComment, setLike, deleteComment } from "./interactions";
import { updateProfile } from "./social";
import {
    db,
    user,
    userFollow,
    userActivity,
    releaseGroup,
    artist,
    activityLike,
    activityComment,
    eq,
    inArray,
} from "@melolist/db";

const url = process.env.TEST_DATABASE_URL;
const isolated =
    url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

async function fixture() {
    const seed = crypto.randomUUID().slice(0, 8);
    const owner = "owner_" + seed,
        viewer = "viewer_" + seed,
        other = "other_" + seed;
    const users = [owner, viewer, other];
    const artistId = crypto.randomUUID(),
        group = crypto.randomUUID(),
        id = crypto.randomUUID();
    await db
        .insert(user)
        .values(
            users.map((id) => ({
                id,
                username: id,
                email: id + "@example.test",
                name: "Test listener",
                emailVerified: true,
            })),
        );
    await db.insert(artist).values({ id: artistId, name: seed });
    await db
        .insert(releaseGroup)
        .values({
            id: group,
            musicbrainzId: crypto.randomUUID(),
            artistId,
            primaryArtistCredit: seed,
            title: seed,
        });
    await db
        .insert(userActivity)
        .values({
            id,
            userId: owner,
            releaseGroupId: group,
            type: "rated",
            rating: 80,
        });
    async function cleanup() {
        await db.delete(user).where(inArray(user.id, users));
        await db.delete(releaseGroup).where(eq(releaseGroup.id, group));
        await db.delete(artist).where(eq(artist.id, artistId));
    }
    return { id, owner, viewer, other, group, cleanup };
}

test.skipIf(!isolated)(
    "pending and revoked followers cannot read or change private discussions",
    async () => {
        const { id, owner, viewer, cleanup } = await fixture();
        try {
            await updateProfile(owner, { isPrivate: true });
            await db
                .insert(userFollow)
                .values({
                    followerId: viewer,
                    followingId: owner,
                    pending: true,
                });
            const message = crypto.randomUUID();
            expect(await setLike(id, viewer, true)).toBeNull();
            expect(await comments(id, viewer)).toBeNull();
            expect(
                await postComment(id, viewer, message, "pending"),
            ).toBeNull();
            await db
                .update(userFollow)
                .set({ pending: false })
                .where(eq(userFollow.followerId, viewer));
            await Promise.all([
                setLike(id, viewer, true),
                setLike(id, viewer, true),
            ]);
            expect(await comments(id, viewer)).toMatchObject({
                likes: 1,
                liked: true,
            });
            expect(await setLike(id, viewer, false)).toEqual({
                likes: 0,
                liked: false,
            });
            expect(await setLike(id, viewer, false)).toEqual({
                likes: 0,
                liked: false,
            });
            await postComment(id, viewer, message, "hello");
            await postComment(id, viewer, message, "hello");
            expect((await feed(viewer, "following")).items[0]).toMatchObject({
                comments: 1,
                liked: false,
            });
            expect((await feed(owner, "mine")).items[0]).toMatchObject({
                comments: 1,
                likes: 0,
            });
            await db
                .delete(userFollow)
                .where(eq(userFollow.followerId, viewer));
            expect(await comments(id, viewer)).toBeNull();
            expect(await setLike(id, viewer, true)).toBeNull();
            expect(
                await postComment(id, viewer, crypto.randomUUID(), "revoked"),
            ).toBeNull();
            expect(await deleteComment(id, viewer, message)).toBe(false);
            expect(await deleteComment(id, owner, message)).toBe(true);
        } finally {
            await cleanup();
        }
    },
);

test.skipIf(!isolated)(
    "comment audience, moderation and activity cleanup",
    async () => {
        const { id, owner, viewer, other, group, cleanup } = await fixture();
        try {
            const first = crypto.randomUUID(),
                second = crypto.randomUUID();
            await postComment(id, viewer, first, "one");
            expect((await comments(id, other))?.items[0]?.canDelete).toBe(
                false,
            );
            expect(await deleteComment(id, other, first)).toBe(false);
            await updateProfile(viewer, { isPrivate: true });
            expect((await comments(id, other))?.comments).toBe(0);
            expect((await comments(id, owner))?.comments).toBe(1);
            await db
                .insert(userActivity)
                .values({
                    userId: owner,
                    releaseGroupId: group,
                    type: "rated",
                    rating: 90,
                });
            expect(
                (await feed(other, "community")).items.some(
                    (row) => row.id === id,
                ),
            ).toBe(false);
            expect(
                (await feed(owner, "mine")).items.some((row) => row.id === id),
            ).toBe(true);
            await db
                .insert(userFollow)
                .values({ followerId: other, followingId: viewer });
            expect(
                (await feed(other, "community")).items.some(
                    (row) => row.id === id,
                ),
            ).toBe(true);
            expect((await comments(id, other))?.items[0]?.body).toBe("one");
            expect(await deleteComment(id, viewer, first)).toBe(true);
            await postComment(id, other, second, "two");
            await setLike(id, viewer, true);

            expect(
                (await feed(owner, "mine")).items.some((row) => row.id === id),
            ).toBe(true);
            await db.delete(userActivity).where(eq(userActivity.id, id));
            expect(await comments(id, viewer)).toBeNull();
            expect(
                await db
                    .select()
                    .from(activityComment)
                    .where(eq(activityComment.id, second)),
            ).toHaveLength(0);
            expect(
                await db
                    .select()
                    .from(activityLike)
                    .where(eq(activityLike.activityId, id)),
            ).toHaveLength(0);
        } finally {
            await cleanup();
        }
    },
);

test.skipIf(!isolated)(
    "older comments keep a stable order even with identical timestamps",
    async () => {
        const { id, owner, viewer, cleanup } = await fixture();
        try {
            const createdAt = new Date();
            await db
                .insert(activityComment)
                .values(
                    Array.from({ length: 18 }, (_, i) => ({
                        activityId: id,
                        userId: viewer,
                        createdAt,
                        body: "reply " + i,
                    })),
                );
            const page = (await comments(id, owner))!;
            expect(page.comments).toBe(18);
            expect(page.items).toHaveLength(15);
            const cursor = parseCursor(page.before!)!;
            await deleteComment(id, owner, cursor.id);
            const older = (await comments(id, owner, cursor))!;
            expect(older.before).toBeNull();
            expect(older.items).toHaveLength(3);
            const ids = [...older.items, ...page.items].map((r) => r.id);
            expect(new Set(ids).size).toBe(18);
            expect(ids).toEqual([...ids].sort());
        } finally {
            await cleanup();
        }
    },
);

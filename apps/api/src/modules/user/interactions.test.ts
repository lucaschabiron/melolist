import { removal, setHidden } from "./removal";
import { editReview } from "./library";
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
    userLibraryItem,
    userReview,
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
    await db.insert(releaseGroup).values({
        id: group,
        musicbrainzId: crypto.randomUUID(),
        artistId,
        primaryArtistCredit: seed,
        title: seed,
    });
    await db.insert(userActivity).values({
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
            await db.insert(userFollow).values({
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
            await db.insert(userActivity).values({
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
            await db.insert(activityComment).values(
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

test.skipIf(!isolated)(
    "hiding is reversible, and a new comment invalidates a removal preview",
    async () => {
        const { id, owner, viewer, cleanup } = await fixture();
        try {
            expect(await setHidden(viewer, id, true)).toBe(false);
            expect(await removal(viewer, "activity", id)).toBeNull();
            await setLike(id, viewer, true);
            expect(await setHidden(owner, id, true)).toBe(true);
            expect((await feed(owner, "mine")).items[0]).toMatchObject({
                id,
                likes: 1,
            });
            expect(await setHidden(owner, id, false)).toBe(true);
            const first = await removal(owner, "activity", id);
            if (!first || typeof first === "string" || !("version" in first))
                throw Error("missing preview");
            await postComment(id, viewer, crypto.randomUUID(), "hello");
            expect(await removal(owner, "activity", id, first.version)).toBe(
                "changed",
            );
            const second = await removal(owner, "activity", id);
            if (!second || typeof second === "string" || !("version" in second))
                throw Error("missing preview");
            expect(second).toMatchObject({ comments: 1, likes: 1 });
            expect(
                await removal(owner, "activity", id, second.version),
            ).toEqual({ ok: true });
            expect(await comments(id, viewer)).toBeNull();
        } finally {
            await cleanup();
        }
    },
);
test.skipIf(!isolated)(
    "editing just the promoted review's text applies its rating only on save",
    async () => {
        const { owner, group, cleanup } = await fixture();
        try {
            const data = { userId: owner, releaseGroupId: group };
            const reviews = await db
                .insert(userReview)
                .values([
                    { ...data, body: "Earlier", rating: 70, isMain: false },
                    { ...data, body: "Current", rating: 90, isMain: true },
                ])
                .returning();
            const earlier = reviews.find((review) => !review.isMain);
            const main = reviews.find((review) => review.isMain);
            if (!earlier || !main) throw Error("missing reviews");
            await db.insert(userLibraryItem).values({ ...data, rating: 80 });
            async function albumRating() {
                const [album] = await db
                    .select()
                    .from(userLibraryItem)
                    .where(eq(userLibraryItem.userId, owner));
                return album?.rating;
            }

            const preview = await removal(owner, "reviews", main.id);
            if (
                !preview ||
                typeof preview === "string" ||
                !("version" in preview)
            )
                throw Error("missing preview");
            expect(
                await removal(owner, "reviews", main.id, preview.version),
            ).toEqual({ ok: true });
            expect(await albumRating()).toBe(80);

            const saved = await editReview(owner, earlier, {
                rating: earlier.rating,
                tags: earlier.tags,
                body: "Corrected",
            });
            expect(saved).toMatchObject({ isMain: true, body: "Corrected" });
            expect(await albumRating()).toBe(70);
        } finally {
            await cleanup();
        }
    },
);
test.skipIf(!isolated)(
    "deleting the main and last reviews preserves the current independent rating",
    async () => {
        const { id, owner, viewer, group, cleanup } = await fixture();
        try {
            const data = { userId: owner, releaseGroupId: group };
            await db.insert(userLibraryItem).values({ ...data, rating: 80 });
            const previous = crypto.randomUUID(),
                main = crypto.randomUUID();
            await db.insert(userReview).values([
                {
                    ...data,
                    id: previous,
                    body: "Earlier",
                    rating: 70,
                    isMain: false,
                },
                {
                    ...data,
                    id: main,
                    body: "Current",
                    rating: 90,
                    isMain: true,
                },
            ]);
            await db
                .update(userActivity)
                .set({ reviewId: main, type: "reviewed" })
                .where(eq(userActivity.id, id));
            await postComment(id, viewer, crypto.randomUUID(), "hello");
            for (const review of [main, previous]) {
                const preview = await removal(owner, "reviews", review);
                if (
                    !preview ||
                    typeof preview === "string" ||
                    !("version" in preview)
                )
                    throw Error("missing preview");
                expect(preview.comments).toBe(review === main ? 1 : 0);
                expect(
                    await removal(viewer, "reviews", review, preview.version),
                ).toBeNull();
                expect(
                    await removal(owner, "reviews", review, preview.version),
                ).toEqual({ ok: true });
                const [album] = await db
                    .select()
                    .from(userLibraryItem)
                    .where(eq(userLibraryItem.userId, owner));
                expect(album?.rating).toBe(80);
                const [remaining] = await db
                    .select()
                    .from(userReview)
                    .where(eq(userReview.userId, owner));
                if (review === main)
                    expect(remaining).toMatchObject({
                        id: previous,
                        isMain: true,
                    });
                else expect(remaining).toBeUndefined();
            }
        } finally {
            await cleanup();
        }
    },
);

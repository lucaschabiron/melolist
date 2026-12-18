import { test, expect } from "bun:test";
import {
    db,
    user,
    artist,
    releaseGroup,
    diaryEntry,
    userLibraryItem,
    albumRatingChange,
    userActivity,
    eq,
} from "@melolist/db";
import {
    artistsFor,
    saveEntry,
    createReview,
    editReview,
    editListen,
    diaryDate,
    type EntryChange,
} from "./library";

test("diary dates keep calendar days and reject impossible dates", () => {
    expect(diaryDate("2024-02-29")?.toISOString()).toBe(
        "2024-02-29T12:00:00.000Z",
    );
    expect(diaryDate("2025-02-29")).toBeNull();
    expect(diaryDate("2050-01-03")).toBeNull();
});

const url = process.env.TEST_DATABASE_URL;
const isolated =
    url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
test.skipIf(!isolated)(
    "favorite, copies, rating, history and archive are independent",
    async () => {
        const id = crypto.randomUUID(),
            group = crypto.randomUUID(),
            aid = crypto.randomUUID(),
            mbid = crypto.randomUUID();
        const save = (change: EntryChange) =>
            db.transaction((tx) => saveEntry(tx, id, group, change));
        await db.insert(user).values({
            id,
            username: "lib" + id.slice(0, 8),
            name: "Test listener",
            email: id + "@example.test",
            emailVerified: true,
        });
        try {
            await db
                .insert(artist)
                .values({ id: aid, name: id, musicbrainzId: mbid });
            await db.insert(releaseGroup).values({
                id: group,
                artistId: aid,
                musicbrainzId: crypto.randomUUID(),
                primaryArtistCredit: id,
                title: id,
                releaseType: "album",
            });
            expect(
                await save({ wanted: true, copies: { vinyl: 2, cd: 1 } }),
            ).toMatchObject({ heard: false, wanted: true, owned: true });
            expect(
                await db
                    .select()
                    .from(userActivity)
                    .where(eq(userActivity.userId, id)),
            ).toHaveLength(0);
            expect(await save({ favorite: true })).toMatchObject({
                heard: false,
                wanted: true,
                favorite: true,
                rating: null,
            });
            expect(await save({ rating: 0 })).toMatchObject({
                heard: true,
                wanted: false,
                favorite: true,
                rating: 0,
                listenedAt: null,
            });
            expect((await artistsFor(id, mbid))[0]).toMatchObject({
                average: 0,
                rated: 1,
                favorite: false,
            });
            const first = {
                date: diaryDate("2025-05-01")!,
                logId: crypto.randomUUID(),
            };
            await Promise.all([save(first), save(first)]);
            const next = await save({ date: diaryDate("2025-04-02")! });
            expect(next?.listenedAt).toEqual(first.date);
            const events = () =>
                db.select().from(diaryEntry).where(eq(diaryEntry.userId, id));
            expect(await events()).toHaveLength(2);
            const note = async () =>
                (await events()).find((e) => e.id === first.logId)?.note;
            expect(
                await editListen(
                    id,
                    first.logId,
                    undefined,
                    "  A private thought  ",
                ),
            ).toBeTrue();
            expect(
                await editListen(
                    "someone-else",
                    first.logId,
                    undefined,
                    "overwrite",
                ),
            ).toBeFalse();
            expect(
                await editListen("someone-else", first.logId, undefined, null),
            ).toBeFalse();
            await save(first);
            expect(await note()).toBe("A private thought");
            expect(await editListen("someone-else", first.logId, null)).toBe(
                false,
            );
            expect(
                await editListen(id, first.logId, diaryDate("2024-01-01")),
            ).toBe(true);
            expect(await note()).toBe("A private thought");
            expect(
                await editListen(id, first.logId, undefined, "Updated"),
            ).toBeTrue();
            expect(await note()).toBe("Updated");
            expect(
                await editListen(id, first.logId, undefined, null),
            ).toBeTrue();
            expect(await note()).toBeNull();
            expect(await editListen(id, first.logId, null)).toBe(true);
            expect(await events()).toHaveLength(1);
            expect(await save({ heard: false })).toBeNull();
            expect(await save({ archived: true })).toMatchObject({
                archived: true,
                rating: 0,
                listenedAt: diaryDate("2025-04-02"),
                copies: { vinyl: 2, cd: 1 },
            });
            expect((await artistsFor(id, mbid))[0]?.average).toBeNull();
            await save({ archived: false });
            await Promise.all([
                save({ copies: {} }),
                save({ favorite: false }),
            ]);
            expect(
                (
                    await db
                        .select()
                        .from(userLibraryItem)
                        .where(eq(userLibraryItem.userId, id))
                )[0],
            ).toMatchObject({
                heard: true,
                favorite: false,
                owned: false,
                rating: 0,
            });
            const draft = {
                rating: 85,
                date: first.date,
                body: "Test",
                tags: ["a"],
                requestId: crypto.randomUUID(),
            };
            const retries = await Promise.all([
                createReview(id, group, draft),
                createReview(id, group, draft),
            ]);
            expect(retries.map((r) => r?.id)).toEqual([
                draft.requestId,
                draft.requestId,
            ]);
            expect(await events()).toHaveLength(2);
            expect(
                await createReview(id, group, { ...draft, body: "changed" }),
            ).toBeNull();
            expect(
                await createReview(id, group, { ...draft, date: undefined }),
            ).toBeNull();
            const posts = await db
                .select()
                .from(userActivity)
                .where(eq(userActivity.userId, id));
            expect(posts.filter((p) => p.type === "reviewed")).toHaveLength(1);
            // A new form is a deliberate repeat, even on the same day.
            const main = await createReview(id, group, {
                ...draft,
                requestId: crypto.randomUUID(),
            });
            expect(await events()).toHaveLength(3);
            const changes = { body: "Reconsidered", tags: [], rating: 78 };
            expect(
                await editReview("another-user", retries[0]!, changes),
            ).toBeUndefined();
            expect(await editReview(id, retries[0]!, changes)).toMatchObject({
                ...changes,
                isMain: false,
            });
            expect((await save({}))?.rating).toBe(85);
            await editReview(id, main!, changes);
            expect((await save({ rating: 78 }))?.rating).toBe(78);
            await save({ rating: null });
            expect(await events()).toHaveLength(3);
            // Replays, an older review and an unchanged score add no history.
            const history = await db
                .select({
                    previous: albumRatingChange.previous,
                    rating: albumRatingChange.rating,
                })
                .from(albumRatingChange)
                .where(eq(albumRatingChange.itemId, next!.id))
                .orderBy(albumRatingChange.id);
            expect(history).toEqual([
                { previous: null, rating: 0 },
                { previous: 0, rating: 85 },
                { previous: 85, rating: 78 },
                { previous: 78, rating: null },
            ]);
        } finally {
            await db.delete(user).where(eq(user.id, id));
            await db.delete(releaseGroup).where(eq(releaseGroup.id, group));
            await db.delete(artist).where(eq(artist.id, aid));
        }
    },
);

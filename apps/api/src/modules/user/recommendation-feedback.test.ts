import { test, expect } from "bun:test";
import {
    db,
    sql,
    user,
    artist,
    releaseGroup,
    userLibraryItem,
    userProfileTable,
    inArray,
    eq,
} from "@melolist/db";
import { recordFeedback, learnedPreferences } from "./recommendation-feedback";
import { recommendations } from "./recommendations";

const url = process.env.TEST_DATABASE_URL;
const isolated =
    !!url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

async function fixture(
    run: (me: string, other: string, ids: string[]) => Promise<void>,
) {
    const me = crypto.randomUUID(),
        other = crypto.randomUUID();
    const ids = Array.from({ length: 6 }, () => crypto.randomUUID());
    try {
        await db.insert(user).values(
            [me, other].map((id) => ({
                id,
                name: "Listener",
                email: id + "@example.test",
                emailVerified: true,
                username: id,
            })),
        );
        await db.insert(artist).values(ids.map((id) => ({ id, name: id })));
        await db.insert(releaseGroup).values(
            ids.map((id) => ({
                id,
                artistId: id,
                title: "Record",
                primaryArtistCredit: id,
                releaseType: "album" as const,
                coverArtUrl: "https://example.test/cover.jpg",
            })),
        );
        await run(me, other, ids);
    } finally {
        await db.delete(user).where(inArray(user.id, [me, other]));
        await db.delete(artist).where(inArray(artist.id, ids));
    }
}
test.skipIf(!isolated)(
    "only similar, verified public listeners with three shared ratings can influence picks",
    () =>
        fixture(async (me, other, ids) => {
            const target = ids[3]!;
            const matches = async () =>
                (await recommendations(me)).find((p) => p.mbid === target)
                    ?.reason === "listeners";
            const rate = (
                userId: string,
                releaseGroupId: string,
                rating = 90,
            ) => ({ userId, releaseGroupId, heard: true, rating });
            await db
                .insert(userLibraryItem)
                .values([
                    ...ids
                        .slice(0, 2)
                        .flatMap((id) => [rate(me, id), rate(other, id)]),
                    rate(other, target, 100),
                ]);
            expect(await matches()).toBeFalse();
            await db
                .insert(userLibraryItem)
                .values([rate(me, ids[2]!), rate(other, ids[2]!)]);
            expect(await matches()).toBeTrue();
            await db
                .insert(userProfileTable)
                .values({ userId: other, isPrivate: true });
            expect(await matches()).toBeFalse();
            await db
                .delete(userProfileTable)
                .where(eq(userProfileTable.userId, other));
            await db
                .update(user)
                .set({ emailVerified: false })
                .where(eq(user.id, other));
            expect(await matches()).toBeFalse();
            await db
                .update(user)
                .set({ emailVerified: true })
                .where(eq(user.id, other));
            await db.execute(
                sql`UPDATE user_library_item SET archived=true WHERE release_group_id=${target}`,
            );
            expect(await matches()).toBeFalse();
            await db.execute(
                sql`UPDATE user_library_item SET archived=false,rating=CASE WHEN release_group_id=${target} THEN 100 ELSE 5 END WHERE user_id=${other}`,
            );
            expect(await matches()).toBeFalse();
        }),
);

test.skipIf(!isolated)(
    "hiding persists only for the viewer, survives a late click, and can be undone",
    () =>
        fixture(async (me, other, ids) => {
            const album = ids[0]!;
            const shown = async (viewer: string) =>
                (await recommendations(viewer)).some((p) => p.mbid === album);
            await recordFeedback(me, album, {
                action: "hide",
                reason: "explore",
            });
            await recordFeedback(me, album, {
                action: "open",
                reason: "genre",
            });
            expect(await shown(me)).toBeFalse();
            expect(await shown(other)).toBeTrue();
            expect(
                (
                    await db.execute<{ adjustment: number }>(
                        learnedPreferences(me),
                    )
                ).rows[0]!.adjustment,
            ).toBeLessThan(0);
            await recordFeedback(me, album, { action: "undo" });
            expect(await shown(me)).toBeTrue();
            expect(
                (await db.execute(learnedPreferences(me))).rows,
            ).toHaveLength(0);
            expect(
                (
                    await db.execute(
                        sql`SELECT 1 FROM user_library_item WHERE user_id=${me}`,
                    )
                ).rows,
            ).toHaveLength(0);
        }),
);

test.skipIf(!isolated)(
    "learning waits for listening outcomes, follows edits, and forgets old evidence",
    () =>
        fixture(async (me, other, ids) => {
            const album = ids[0]!;
            const adjustments = async (viewer = me) =>
                (
                    await db.execute<{ reason: string; adjustment: number }>(
                        learnedPreferences(viewer),
                    )
                ).rows;
            await recordFeedback(me, album, {
                action: "open",
                reason: "listeners",
            });
            await recordFeedback(me, album, {
                action: "open",
                reason: "genre",
            });
            await recordFeedback(me, album, {
                action: "hide",
                reason: "listeners",
            });
            await recordFeedback(me, album, { action: "undo" });
            await db
                .insert(userLibraryItem)
                .values({ userId: me, releaseGroupId: album, wanted: true });
            expect(await adjustments()).toHaveLength(0);
            await db
                .update(userLibraryItem)
                .set({ heard: true, wanted: false })
                .where(eq(userLibraryItem.userId, me));
            expect(await adjustments()).toHaveLength(0);
            await db
                .update(userLibraryItem)
                .set({ rating: 95 })
                .where(eq(userLibraryItem.userId, me));
            const positive = await adjustments();
            expect(positive).toHaveLength(1);
            expect(positive[0]!.reason).toBe("listeners");
            expect(positive[0]!.adjustment).toBeCloseTo(0.25, 2);
            expect(await adjustments(other)).toHaveLength(0);
            await db
                .update(userLibraryItem)
                .set({ rating: 0 })
                .where(eq(userLibraryItem.userId, me));
            expect((await adjustments())[0]!.adjustment).toBeLessThan(0);
            await db
                .update(userLibraryItem)
                .set({ archived: true })
                .where(eq(userLibraryItem.userId, me));
            expect(await adjustments()).toHaveLength(0);
            await db
                .update(userLibraryItem)
                .set({ archived: false, favorite: true })
                .where(eq(userLibraryItem.userId, me));
            expect((await adjustments())[0]!.adjustment).toBeGreaterThan(0);
            await db.execute(
                sql`UPDATE recommendation_feedback SET opened_at=now()-interval '91 days' WHERE user_id=${me}`,
            );
            expect(await adjustments()).toHaveLength(0);
        }),
);

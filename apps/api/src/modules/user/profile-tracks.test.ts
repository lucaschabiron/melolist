import { expect, test } from "bun:test";
import {
    db,
    eq,
    inArray,
    recording,
    user,
    userTrackRating,
    account,
    userProfileTable,
} from "@melolist/db";

const url = process.env.TEST_DATABASE_URL;
const isolated =
    !!url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

test.skipIf(!isolated)(
    "Top tracks respects access and identifies changes across pages of tied ratings",
    async () => {
        const { auth } = await import("../../lib/auth");
        const { userController } = await import("./index");
        const suffix = crypto.randomUUID().slice(0, 8);
        const viewer = "viewer_" + suffix;
        const owner = "owner_" + suffix;
        const password = crypto.randomUUID();
        const ids = Array.from({ length: 101 }, () =>
            crypto.randomUUID(),
        ).sort();
        try {
            await db.insert(user).values(
                [viewer, owner].map((id) => ({
                    id,
                    username: id,
                    name: "Listener",
                    email: id + "@example.test",
                    emailVerified: true,
                })),
            );
            const context = await auth.$context;
            await db.insert(account).values({
                id: viewer,
                userId: viewer,
                accountId: viewer,
                providerId: "credential",
                password: await context.password.hash(password),
            });
            const login = await auth.api.signInEmail({
                body: { email: viewer + "@example.test", password },
                asResponse: true,
            });
            const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
            const read = async (offset: number) => {
                const res = await userController.handle(
                    new Request(
                        `http://localhost/users/${owner}/tracks?limit=500&offset=${offset}`,
                        { headers: { cookie } },
                    ),
                );
                expect(res.status).toBe(200);
                return res.json();
            };
            await db
                .insert(recording)
                .values(ids.map((id) => ({ id, title: "Test track" })));
            const updatedAt = new Date("2026-01-01");
            await db.insert(userTrackRating).values(
                ids
                    .map((recordingId, i) => ({
                        userId: owner,
                        recordingId,
                        rating: i === 100 ? 0 : 80,
                        updatedAt,
                    }))
                    .reverse(),
            );
            const first = await read(0);
            const last = await read(100);
            expect(first.total).toBe(101);
            expect(first.items).toHaveLength(100);
            expect(
                first.items.map(
                    (track: { recordingId: string }) => track.recordingId,
                ),
            ).toEqual(ids.slice(0, 100));
            expect(last.items).toMatchObject([
                { recordingId: ids[100], rating: 0 },
            ]);

            expect(typeof first.revision).toBe("string");
            expect(last.revision).toBe(first.revision);
            // Same total and timestamp, but a track now crosses the page boundary.
            await db
                .update(userTrackRating)
                .set({ rating: 95, updatedAt })
                .where(eq(userTrackRating.recordingId, ids[100]!));
            const changed = await read(100);
            expect(changed.revision).not.toBe(first.revision);
            expect(changed.items[0].recordingId).toBe(ids[99]);
            await db
                .insert(userProfileTable)
                .values({ userId: owner, isPrivate: true });
            expect(await read(0)).toEqual({
                privateProfile: true,
                message: "Private profile",
            });
        } finally {
            await db.delete(user).where(inArray(user.id, [viewer, owner]));
            await db.delete(recording).where(inArray(recording.id, ids));
        }
    },
);

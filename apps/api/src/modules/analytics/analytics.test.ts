import { afterEach, beforeEach, expect, test } from "bun:test";
import {
    account,
    artist,
    db,
    eq,
    inArray,
    user,
    sql,
    recording,
    releaseGroup,
    release,
    releaseMedium,
    releaseTrack,
    catalogIdentifier,
} from "@melolist/db";
import { audienceController, expireAudience } from "./collect";
import { auth } from "../../lib/auth";
import { userController } from "../user";

const url = process.env.TEST_DATABASE_URL;
const env: Record<string, string | undefined> = process.env;
const appUrl = env.APP_URL;
beforeEach(() => {
    env.APP_URL = "http://localhost:3001";
});
afterEach(() => {
    if (appUrl === undefined) delete env.APP_URL;
    else env.APP_URL = appUrl;
});
const isolated =
    !!url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

async function login(id: string) {
    const password = crypto.randomUUID();
    const context = await auth.$context;
    await db.insert(user).values({
        id,
        username: id,
        email: id + "@example.test",
        name: "Listener",
        emailVerified: true,
    });
    await db.insert(account).values({
        id,
        userId: id,
        accountId: id,
        providerId: "credential",
        password: await context.password.hash(password),
    });
    const res = await auth.api.signInEmail({
        body: { email: id + "@example.test", password },
        asResponse: true,
    });
    return res.headers.get("set-cookie")!.split(";")[0]!;
}

const read = (cookie = "", query = "") =>
    userController.handle(
        new Request("http://localhost/users/me/analytics" + query, {
            headers: { cookie },
        }),
    );

const collect = (body: unknown, headers: Record<string, string> = {}) =>
    audienceController.handle(
        new Request("http://localhost/catalog/audience", {
            method: "POST",
            headers: {
                "content-type": "application/json",
                origin: "http://localhost:3001",
                ...headers,
            },
            body: JSON.stringify(body),
        }),
    );

test.skipIf(!isolated)(
    "only consent-compatible anonymous steps enter the report once",
    async () => {
        const previous = process.env.ADMIN_USER_ID;
        const id = crypto.randomUUID();
        const owner = "owner" + id.slice(0, 8);
        const hit = {
            visit: crypto.randomUUID(),
            position: 1,
            step: "/artist",
            item: id,
            tag: "standard",
        };
        try {
            const self = await login(owner);
            await db.insert(artist).values({ id, name: "River Sun" });
            delete process.env.ADMIN_USER_ID;
            expect((await collect(hit)).status).toBe(404);
            process.env.ADMIN_USER_ID = owner;
            expect((await collect({ ...hit, userId: owner })).status).toBe(400);
            expect(
                (await collect({ ...hit, extra: "x".repeat(1500) })).status,
            ).toBe(413);
            expect((await collect({ ...hit, position: 201 })).status).toBe(400);
            expect(
                (await collect(hit, { origin: "https://other.invalid" }))
                    .status,
            ).toBe(403);
            expect((await collect({ ...hit, step: "/profile/alice" })).ok).toBe(
                false,
            );
            expect((await collect({ ...hit, step: "/profile" })).ok).toBe(
                false,
            );
            expect((await collect({ ...hit, step: "/album" })).ok).toBe(false);
            expect((await collect({ ...hit, position: 0 })).ok).toBe(false);
            await collect({ ...hit, position: 2 }, { dnt: "1" });
            await collect({ ...hit, position: 3 }, { "sec-gpc": "1" });
            expect((await collect(hit)).status).toBe(204);
            expect((await collect(hit)).status).toBe(204);
            const report = await (await read(self, "?kind=artist")).json();
            expect(report.items).toContainEqual(
                expect.objectContaining({
                    id,
                    title: "River Sun",
                    views: 1,
                    visits: 1,
                    entries: 1,
                }),
            );
            expect(JSON.stringify(report)).not.toContain(hit.visit);
        } finally {
            if (previous === undefined) delete process.env.ADMIN_USER_ID;
            else process.env.ADMIN_USER_ID = previous;
            await db.execute(
                sql`DELETE FROM audience_step WHERE visit=${hit.visit}`,
            );
            await db.delete(user).where(eq(user.id, owner));
            await db.delete(artist).where(eq(artist.id, id));
        }
    },
);

test.skipIf(!isolated)(
    "analytics requires one configured verified account, even on direct requests",
    async () => {
        const previous = process.env.ADMIN_USER_ID;
        const owner = "owner" + crypto.randomUUID().slice(0, 8);
        const other = "other" + crypto.randomUUID().slice(0, 8);
        try {
            const self = await login(owner);
            const member = await login(other);
            delete process.env.ADMIN_USER_ID;
            expect((await read(self)).status).toBe(404);
            process.env.ADMIN_USER_ID = owner;
            expect((await read()).status).toBe(401);
            expect((await read(member, "?userId=" + owner)).status).toBe(404);
            const report = await read(self);
            expect(report.status).toBe(200);
            expect(report.headers.get("cache-control")).toContain("no-store");
            await db
                .update(user)
                .set({ emailVerified: false })
                .where(eq(user.id, owner));
            expect((await read(self)).status).toBe(404);
        } finally {
            if (previous === undefined) delete process.env.ADMIN_USER_ID;
            else process.env.ADMIN_USER_ID = previous;
            await db.delete(user).where(inArray(user.id, [owner, other]));
        }
    },
);

test.skipIf(!isolated)(
    "an ordered journey preserves repeat views and merges recording aliases across editions",
    async () => {
        const previous = process.env.ADMIN_USER_ID;
        const id = crypto.randomUUID(),
            album = crypto.randomUUID(),
            track = crypto.randomUUID(),
            alias = crypto.randomUUID();
        const visit = crypto.randomUUID(),
            robot = crypto.randomUUID();
        const owner = "owner" + id.slice(0, 8);
        try {
            const self = await login(owner);
            process.env.ADMIN_USER_ID = owner;
            await db.insert(artist).values({ id, name: "River Sun" });
            await db.insert(releaseGroup).values({
                id: album,
                artistId: id,
                title: "Sky",
                primaryArtistCredit: "River Sun",
            });
            await db.insert(recording).values({ id: track, title: "Voyage" });
            await db.insert(catalogIdentifier).values({
                provider: "musicbrainz",
                kind: "recording",
                externalId: alias,
                recordingId: track,
            });
            for (let i = 0; i < 2; i++) {
                const edition = crypto.randomUUID();
                await db.insert(release).values({
                    id: edition,
                    releaseGroupId: album,
                    title: "Sky",
                });
                await db
                    .insert(releaseMedium)
                    .values({ id: edition, releaseId: edition, position: 1 });
                await db.insert(releaseTrack).values({
                    mediumId: edition,
                    recordingId: track,
                    position: 1,
                    title: "Voyage",
                });
            }
            const steps = [
                { step: "/track", item: alias },
                { step: "streaming-clicked" },
                { step: "/artist", item: id },
                { step: "/album", item: album },
                { step: "/track", item: track },
            ];
            for (const [i, event] of Array.from(steps.entries()).reverse()) {
                expect(
                    (
                        await collect({
                            visit,
                            position: i + 1,
                            tag: "standard",
                            ...event,
                        })
                    ).status,
                ).toBe(204);
            }
            await collect({
                visit: robot,
                position: 1,
                step: "/track",
                item: track,
                tag: "standard",
            });
            await collect({
                visit: robot,
                position: 2,
                step: "/album",
                item: album,
                tag: "rapid",
            });
            const forTrack = async (extra: string) =>
                (await read(self, "?kind=track&" + extra)).json();
            const report = await forTrack("traffic=standard");
            expect(
                report.items.find((row: { id: string }) => row.id === track),
            ).toMatchObject({
                title: "Voyage",
                credit: "River Sun",
                visits: 1,
                views: 2,
                entries: 1,
                engaged: 1,
                clicks: 1,
            });
            const details = await forTrack(
                "item=" + track + "&traffic=engaged",
            );
            expect(details.visits).toBe(1);
            expect(
                details.journeys[0].steps.map(
                    (s: { title: string }) => s.title,
                ),
            ).toEqual([
                "Voyage",
                "streaming-clicked",
                "River Sun",
                "Sky",
                "Voyage",
            ]);
            expect(
                (await forTrack("item=" + track + "&traffic=suspected")).visits,
            ).toBe(1);
            expect((await forTrack("item=" + track)).visits).toBe(2);
            expect(
                (await forTrack("item=" + track + "&traffic=passive")).visits,
            ).toBe(1);
            await db.execute(
                sql`UPDATE audience_step SET received=now()-interval '2 days' WHERE visit=${robot}`,
            );
            expect((await forTrack("item=" + track + "&days=1")).visits).toBe(
                1,
            );
            expect((await read(self, "?days=10000")).status).toBe(400);
            await db.execute(
                sql`UPDATE audience_step SET received=now()-interval '31 days' WHERE visit=${robot}`,
            );
            await expireAudience();
            expect((await forTrack("item=" + track + "&days=30")).visits).toBe(
                1,
            );
            const removed = await db.execute(
                sql`SELECT 1 FROM audience_step WHERE visit=${robot}`,
            );
            expect(removed.rows).toHaveLength(0);
        } finally {
            if (previous === undefined) delete process.env.ADMIN_USER_ID;
            else process.env.ADMIN_USER_ID = previous;
            await db.execute(
                sql`DELETE FROM audience_step WHERE visit IN (${visit},${robot})`,
            );
            await db.delete(user).where(eq(user.id, owner));
            await db.delete(releaseGroup).where(eq(releaseGroup.id, album));
            await db.delete(artist).where(eq(artist.id, id));
            await db.delete(recording).where(eq(recording.id, track));
        }
    },
);

import { afterEach, beforeEach, expect, test } from "bun:test";
import { Secret, TOTP } from "otpauth";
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
    diaryEntry,
    userTrackRating,
    userLibraryItem,
    userReview,
} from "@melolist/db";
import { audienceController, expireAudience } from "./collect";
import { auth } from "../../lib/auth";
import { userController } from "../user";

const url = process.env.TEST_DATABASE_URL;
const env: Record<string, string | undefined> = process.env;
const appUrl = env.APP_URL;
const secret = env.ADMIN_TOTP_SECRET;
beforeEach(() => {
    env.APP_URL = "http://localhost:3001";
    env.ADMIN_TOTP_SECRET = new Secret({ size: 20 }).base32;
});
afterEach(() => {
    if (secret === undefined) delete env.ADMIN_TOTP_SECRET;
    else env.ADMIN_TOTP_SECRET = secret;
    if (appUrl === undefined) delete env.APP_URL;
    else env.APP_URL = appUrl;
});
const isolated =
    !!url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

async function login(id: string, password = crypto.randomUUID()) {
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
    return signIn(id, password);
}

async function signIn(id: string, password: string) {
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

const access = (
    cookie: string,
    body: unknown,
    origin = "http://localhost:3001",
) =>
    userController.handle(
        new Request("http://localhost/users/me/analytics/access", {
            method: "POST",
            headers: { cookie, origin, "content-type": "application/json" },
            body: JSON.stringify(body),
        }),
    );
const currentCode = () =>
    new TOTP({ secret: env.ADMIN_TOTP_SECRET! }).generate();

async function unlock(cookie: string) {
    const result = await access(cookie, { code: currentCode() });
    expect(result.status).toBe(204);
    return cookie + "; " + result.headers.get("set-cookie")!.split(";")[0];
}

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
            const report = await (
                await read(await unlock(self), "?kind=artist")
            ).json();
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
            expect((await read(self)).status).toBe(403);
            expect((await access(member, { code: currentCode() })).status).toBe(
                404,
            );
            const granted = await unlock(self);
            const report = await read(granted);
            expect(report.status).toBe(200);
            expect(report.headers.get("cache-control")).toContain("no-store");
            await db
                .update(user)
                .set({ emailVerified: false })
                .where(eq(user.id, owner));
            expect((await read(granted)).status).toBe(404);
        } finally {
            if (previous === undefined) delete process.env.ADMIN_USER_ID;
            else process.env.ADMIN_USER_ID = previous;
            await db.delete(user).where(inArray(user.id, [owner, other]));
        }
    },
);

test.skipIf(!isolated)(
    "a single code opens only the requesting login and locking revokes its cookie",
    async () => {
        const previous = env.ADMIN_USER_ID;
        const owner = "owner" + crypto.randomUUID().slice(0, 8);
        const password = crypto.randomUUID();
        try {
            env.ADMIN_USER_ID = owner;
            const first = await login(owner, password);
            const second = await signIn(owner, password);
            const key = env.ADMIN_TOTP_SECRET;
            delete env.ADMIN_TOTP_SECRET;
            expect((await read(first)).status).toBe(404);
            env.ADMIN_TOTP_SECRET = "invalid";
            expect((await read(first)).status).toBe(404);
            env.ADMIN_TOTP_SECRET = key;
            const code = currentCode();
            expect(
                (await access(first, { code }, "https://other.invalid")).status,
            ).toBe(403);
            const attempts = await Promise.all([
                access(first, { code }),
                access(first, { code }),
            ]);
            expect(attempts.map((r) => r.status).sort()).toEqual([204, 403]);
            const success = attempts.find((r) => r.ok)!;
            const header = success.headers.get("set-cookie")!;
            expect(header).toContain("HttpOnly");
            expect(header).toContain("SameSite=Strict");
            expect(header).toContain("Path=/admin");
            expect(header).toContain("Max-Age=900");
            expect(success.headers.get("cache-control")).toContain("no-store");
            const extra = "; " + header.split(";")[0];
            const granted = first + extra;
            expect((await read(granted)).status).toBe(200);
            expect((await read(second + extra)).status).toBe(403);
            expect((await read(first)).status).toBe(403);
            expect((await access(granted, { lock: true })).status).toBe(204);
            expect((await read(granted)).status).toBe(403);
            expect((await access(second, { code })).status).toBe(403);
            for (let i = 0; i < 3; i++)
                expect((await access(first, { code })).status).toBe(403);
            expect((await access(second, { code })).status).toBe(429);
        } finally {
            if (previous === undefined) delete env.ADMIN_USER_ID;
            else env.ADMIN_USER_ID = previous;
            await db.delete(user).where(eq(user.id, owner));
        }
    },
);

test.skipIf(!isolated)(
    "HTTPS grants have a secure host-only cookie and cannot survive sign-out",
    async () => {
        const previous = env.ADMIN_USER_ID;
        const owner = "owner" + crypto.randomUUID().slice(0, 8);
        try {
            env.ADMIN_USER_ID = owner;
            const cookie = await login(owner);
            const origin = "https://app.example.test";
            env.APP_URL = origin;
            expect(
                (await access("", { code: currentCode() }, origin)).status,
            ).toBe(401);
            const response = await access(
                cookie,
                { code: currentCode() },
                origin,
            );
            const raw = response.headers.get("set-cookie")!;
            expect(raw).toMatch(/^__Secure-ml-admin=/);
            expect(raw).toContain("; Secure");
            expect(raw).not.toContain("Domain=");
            const granted = cookie + "; " + raw.split(";")[0];
            expect((await read(granted)).status).toBe(200);
            await auth.api.signOut({ headers: new Headers({ cookie }) });
            expect((await read(granted)).status).toBe(401);
        } finally {
            if (previous === undefined) delete env.ADMIN_USER_ID;
            else env.ADMIN_USER_ID = previous;
            await db.delete(user).where(eq(user.id, owner));
        }
    },
);

test.skipIf(!isolated)(
    "a key rotation or expiry invalidates a grant on the server",
    async () => {
        const previous = env.ADMIN_USER_ID;
        const owner = "owner" + crypto.randomUUID().slice(0, 8);
        try {
            env.ADMIN_USER_ID = owner;
            const self = await unlock(await login(owner));
            const saved = env.ADMIN_TOTP_SECRET;
            env.ADMIN_TOTP_SECRET = new Secret({ size: 20 }).base32;
            expect((await read(self)).status).toBe(403);
            env.ADMIN_TOTP_SECRET = saved;
            expect((await read(self)).status).toBe(200);
            await db.execute(
                sql`UPDATE admin_access SET expires_at=now()-interval '1 minute' WHERE user_id=${owner}`,
            );
            expect((await read(self)).status).toBe(403);
        } finally {
            if (previous === undefined) delete env.ADMIN_USER_ID;
            else env.ADMIN_USER_ID = previous;
            await db.delete(user).where(eq(user.id, owner));
        }
    },
);

test.skipIf(!isolated)(
    "members count signups and unique contributors by UTC creation day without exposing identities",
    async () => {
        const previous = env.ADMIN_USER_ID;
        const id = crypto.randomUUID();
        const owner = "owner" + id.slice(0, 8);
        const pending = "pending" + id,
            active = "active" + id,
            returning = "older" + id;
        try {
            env.ADMIN_USER_ID = owner;
            const loginCookie = await login(owner);
            expect((await read(loginCookie, "?kind=members")).status).toBe(403);
            const self = await unlock(loginCookie);
            const members = async (days = 7) => {
                const response = await read(self, "?kind=members&days=" + days);
                expect(response.status).toBe(200);
                return response.json();
            };
            const before = await members();
            expect(before.daily).toHaveLength(7);
            const yesterday = new Date(Date.now() - 86400000);
            const longAgo = new Date(Date.now() - 40 * 86400000);
            await db.insert(user).values(
                [pending, active, returning].map((userId) => ({
                    id: userId,
                    email: userId + "@example.test",
                    name: "Private listener",
                    emailVerified: userId !== pending,
                    createdAt: userId === returning ? longAgo : yesterday,
                })),
            );
            await db.insert(artist).values({ id, name: "Sample" });
            await db.insert(releaseGroup).values({
                id,
                artistId: id,
                title: "Sky",
                primaryArtistCredit: "Sample",
            });
            await db.insert(recording).values({ id, title: "Voyage" });
            await db.insert(diaryEntry).values(
                [owner, active, returning].map((userId) => ({
                    userId,
                    releaseGroupId: id,
                    at: longAgo,
                    note: "private note",
                })),
            );
            await db
                .insert(userTrackRating)
                .values({ userId: active, recordingId: id, rating: 0 });
            await db.insert(userLibraryItem).values({
                userId: active,
                releaseGroupId: id,
                createdAt: yesterday,
            });
            await db.insert(userReview).values({
                userId: active,
                releaseGroupId: id,
                rating: 60,
                body: "private review",
            });
            const result = await members();
            expect(result).toMatchObject({
                registrations: before.registrations + 2,
                verified: before.verified + 1,
                activated: before.activated + 1,
                active: before.active + 2,
                contributorsByType: {
                    diary: before.contributorsByType.diary + 2,
                    library: before.contributorsByType.library + 1,
                    ratings: before.contributorsByType.ratings + 1,
                    reviews: before.contributorsByType.reviews + 1,
                },
            });
            expect(result.daily[5].registrations).toBe(
                before.daily[5].registrations + 2,
            );
            expect(result.daily[5].active).toBe(before.daily[5].active + 1);
            expect(result.daily[6].active).toBe(before.daily[6].active + 2);
            expect(JSON.stringify(result)).not.toMatch(/@|private|listener/i);
            expect(JSON.stringify(result)).not.toContain(id);
            expect((await members(1)).daily).toEqual(result.daily.slice(-1));
            expect((await members(30)).daily).toHaveLength(30);
            expect((await read(self, "?kind=members&item=" + id)).status).toBe(
                400,
            );
        } finally {
            if (previous === undefined) delete env.ADMIN_USER_ID;
            else env.ADMIN_USER_ID = previous;
            await db
                .delete(user)
                .where(inArray(user.id, [owner, active, pending, returning]));
            await db.delete(releaseGroup).where(eq(releaseGroup.id, id));
            await db.delete(artist).where(eq(artist.id, id));
            await db.delete(recording).where(eq(recording.id, id));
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
            process.env.ADMIN_USER_ID = owner;
            const self = await unlock(await login(owner));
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

import { test } from "bun:test";
import assert from "node:assert/strict";
import {
    db,
    account,
    user,
    recording,
    eq,
    inArray,
    sql,
    artist,
    releaseGroup,
    userLibraryItem,
} from "@melolist/db";
import { userController } from "./index";
import { updateProfile } from "./social";
import { auth } from "../../lib/auth";
async function login(id: string) {
    const password = crypto.randomUUID();
    const context = await auth.$context;
    await db.insert(account).values({
        id,
        userId: id,
        accountId: id,
        providerId: "credential",
        password: await context.password.hash(password),
    });
    const response = await auth.api.signInEmail({
        body: { email: id + "@example.test", password },
        asResponse: true,
    });
    return response.headers.get("set-cookie")!.split(";")[0]!;
}
const url = process.env.TEST_DATABASE_URL;
const isolated =
    !!url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
test.skipIf(!isolated)(
    "the album average includes the signed-in member and excludes private and archived ratings",
    async () => {
        const ids = ["listener", "fan", "hidden"].map(
            (prefix) => prefix + crypto.randomUUID().slice(0, 8),
        );
        const group = crypto.randomUUID(),
            aid = crypto.randomUUID();
        try {
            await db.insert(user).values(
                ids.map((id) => ({
                    id,
                    username: id,
                    email: id + "@example.test",
                    name: "Test",
                    emailVerified: true,
                })),
            );
            const cookie = await login(ids[0]!);
            await db.insert(artist).values({ id: aid, name: "Test" });
            await db.insert(releaseGroup).values({
                id: group,
                artistId: aid,
                title: "Album",
                primaryArtistCredit: "Test",
                releaseType: "album",
            });
            await db.insert(userLibraryItem).values(
                ids.map((userId, i) => ({
                    userId,
                    releaseGroupId: group,
                    heard: true,
                    rating: [0, 95, 100][i]!,
                    archived: i === 2,
                })),
            );
            const scores = async () => {
                const response = await userController.handle(
                    new Request(
                        "http://localhost/users/release-groups/" +
                            group +
                            "/community",
                        { headers: { cookie } },
                    ),
                );
                assert.equal(response.status, 200);
                return (await response.json()).scores;
            };
            assert.deepEqual(await scores(), { count: 2, average: 4.8 });
            await updateProfile(ids[0]!, { isPrivate: true });
            assert.deepEqual(await scores(), { count: 1, average: 9.5 });
            await updateProfile(ids[1]!, { isPrivate: true });
            assert.deepEqual(await scores(), { count: 0, average: null });
        } finally {
            await db.delete(user).where(inArray(user.id, ids));
            await db.delete(releaseGroup).where(eq(releaseGroup.id, group));
            await db.delete(artist).where(eq(artist.id, aid));
        }
    },
);

test.skipIf(!isolated)(
    "members can edit and clear only their own recording ratings through either identifier",
    async () => {
        const users = [
            "friend" + crypto.randomUUID().slice(0, 8),
            "other" + crypto.randomUUID().slice(0, 8),
        ] as const;
        const id = crypto.randomUUID(),
            alias = crypto.randomUUID();
        try {
            await db.insert(user).values(
                users.map((id) => ({
                    id,
                    email: id + "@example.test",
                    username: id,
                    name: "Test",
                    emailVerified: true,
                })),
            );
            const a = await login(users[0]),
                b = await login(users[1]);
            await db.insert(recording).values({ id, title: "Test" });
            await db.execute(
                sql`INSERT INTO catalog_identifier(provider,kind,external_id,recording_id) VALUES ('musicbrainz','recording',${alias},${id})`,
            );
            async function request(
                cookie: string,
                method: "GET" | "PUT" | "DELETE",
                ref: string,
                score?: number,
                expected = 200,
            ) {
                const res = await userController.handle(
                    new Request(
                        "http://localhost/users/me/track-ratings/" + ref,
                        {
                            method,
                            headers: {
                                cookie,
                                "Content-Type": "application/json",
                            },
                            body:
                                score === undefined
                                    ? undefined
                                    : JSON.stringify({ rating: score }),
                        },
                    ),
                );
                assert.equal(res.status, expected);
                if (expected !== 200) return;
                assert.match(
                    res.headers.get("cache-control") ?? "",
                    /no-store/,
                );
                return res.json();
            }
            await request(a, "GET", "bad", undefined, 400);
            await request(a, "GET", crypto.randomUUID(), undefined, 404);
            await request(a, "PUT", id, 10.1, 400);
            assert.equal(
                (await request(a, "PUT", alias, 0)).trackRating.rating,
                0,
            );
            assert.equal((await request(a, "GET", id)).rating, 0);
            assert.equal((await request(b, "GET", id)).rating, null);
            assert.equal(
                (await request(b, "PUT", id, 9)).trackRating.rating,
                9,
            );
            assert.equal(
                (await request(a, "PUT", id, 8.52)).trackRating.rating,
                8.5,
            );
            assert.equal((await request(a, "GET", alias)).rating, 8.5);
            assert.deepEqual((await request(a, "GET", alias)).scores, {
                count: 2,
                average: 8.8,
            });
            await updateProfile(users[1], { isPrivate: true });
            assert.deepEqual((await request(b, "GET", id)).scores, {
                count: 1,
                average: 8.5,
            });
            await request(a, "DELETE", alias);
            assert.deepEqual((await request(a, "GET", alias)).scores, {
                count: 0,
                average: null,
            });
            assert.equal((await request(a, "GET", id)).rating, null);
            assert.equal((await request(b, "GET", alias)).rating, 9);
        } finally {
            await db.delete(user).where(inArray(user.id, users));
            await db.delete(recording).where(eq(recording.id, id));
        }
    },
);

import { test } from "bun:test";
import assert from "node:assert/strict";
import { db, account, user, recording, eq, inArray, sql } from "@melolist/db";
import { userController } from "./index";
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
            await request(a, "DELETE", alias);
            assert.equal((await request(a, "GET", id)).rating, null);
            assert.equal((await request(b, "GET", alias)).rating, 9);
        } finally {
            await db.delete(user).where(inArray(user.id, users));
            await db.delete(recording).where(eq(recording.id, id));
        }
    },
);

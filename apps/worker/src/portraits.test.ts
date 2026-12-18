import { test, expect } from "bun:test";
import { db, sql } from "@melolist/db";
import { fillPortrait } from "./portraits";

const url = process.env.TEST_DATABASE_URL;
const isolated =
    !!url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
test.skipIf(!isolated)(
    "backfill preserves the profile and skips existing artwork",
    async () => {
        const id = crypto.randomUUID();
        const original = globalThis.fetch;
        try {
            await db.execute(
                sql`INSERT INTO artist (name,musicbrainz_id,profile) VALUES ('Test',${id},'{"genres":["rock"]}'::jsonb)`,
            );
            const portrait =
                "https://cdn-images.dzcdn.net/images/artist/" +
                "abcd".repeat(8) +
                "/500x500-000000-80-0-0.jpg";
            globalThis.fetch = (async (input: URL | string) => {
                const url = new URL(input);
                if (url.hostname === "api.deezer.com")
                    return Response.json({
                        type: "artist",
                        name: "Test",
                        id: 9,
                        picture_big: portrait,
                    });
                if (url.searchParams.get("action") === "wbgetentities")
                    return Response.json({
                        entities: {
                            Q12: {
                                claims: {
                                    P434: [
                                        {
                                            mainsnak: {
                                                datavalue: { value: id },
                                            },
                                        },
                                    ],
                                    P2722: [
                                        {
                                            mainsnak: {
                                                datavalue: { value: "9" },
                                            },
                                        },
                                    ],
                                },
                            },
                        },
                    });
                return Response.json({ query: { search: [{ title: "Q12" }] } });
            }) as unknown as typeof fetch;
            const store = {} as Parameters<typeof fillPortrait>[0];
            expect(await fillPortrait(store, id)).toBe("deezer");
            expect(await fillPortrait(store, id)).toBe("skipped");
            const { rows } = await db.execute(
                sql`SELECT image_url, profile->'genres' genres,profile->'photo'->>'deezerId' provider FROM artist WHERE musicbrainz_id=${id}`,
            );
            expect(rows[0]).toEqual({
                image_url: portrait,
                genres: ["rock"],
                provider: "9",
            });
        } finally {
            globalThis.fetch = original;
            await db.execute(
                sql`DELETE FROM artist WHERE musicbrainz_id=${id}`,
            );
        }
    },
);

import { test, expect } from "bun:test";
import { albumImport, db, sql } from "@melolist/db";
import { input, convert } from "./mcp";
import { preview, applyImport, appliedBatch } from "./store";

const base = { artist: "Artist", title: "Album" };
test("only explicit scores are converted, using the supplied scale", () => {
    const rows = convert(
        input.parse({
            source: "Collection",
            scale: 5,
            albums: [base, { ...base, rating: 0 }, { ...base, rating: 4.5 }],
        }),
    );
    expect(rows.map((r) => [r.heard, r.rating])).toEqual([
        [false, null],
        [true, 0],
        [true, 90],
    ]);
    expect(() =>
        convert(
            input.parse({
                source: "Collection",
                scale: 5,
                albums: [{ ...base, rating: 6 }],
            }),
        ),
    ).toThrow();
    expect(
        input.safeParse({
            source: "No",
            scale: 10,
            albums: Array(201).fill(base),
        }).success,
    ).toBe(false);
    expect(
        input.safeParse({
            source: "No",
            scale: 10,
            albums: [{ ...base, title: "  " }],
        }).success,
    ).toBe(false);
});

const url = process.env.TEST_DATABASE_URL;
const isolated =
    !!url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
test.skipIf(!isolated)(
    "MCP can only stage a draft. Confirmation is scoped, atomic, replay-safe and silent",
    async () => {
        const id = crypto.randomUUID(),
            other = crypto.randomUUID(),
            archive = crypto.randomUUID();
        const artist = "Import " + id;
        try {
            await db.execute(sql`INSERT INTO "user"(id,name,email,email_verified,created_at,updated_at)
 VALUES(${id},'Test',${id + "@example.test"},true,now(),now())`);
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${id},${artist})`,
            );
            await db.execute(sql`INSERT INTO release_group(id,artist_id,title,primary_artist_credit)
 VALUES (${id},${id},'Écho',${artist}),(${other},${id},'Next',${artist}),(${archive},${id},'Archive',${artist})`);
            await db.execute(sql`INSERT INTO user_library_item(user_id,release_group_id,heard,rating,favorite,archived)
 VALUES (${id},${id},true,91,true,false),(${id},${archive},true,null,false,true)`);
            const rows = convert(
                input.parse({
                    source: "Test",
                    scale: 100,
                    albums: [
                        { artist, title: "Echo", rating: 0 },
                        { artist, title: "Next" },
                        { artist, title: "Archive", rating: 60 },
                    ],
                }),
            );
            const [draft] = await db
                .insert(albumImport)
                .values({
                    userId: id,
                    source: "Test",
                    rows,
                    count: 3,
                    expiresAt: new Date(Date.now() + 60000),
                })
                .returning();
            const key = draft!.id;
            expect(await preview(other, key)).toBeNull();
            const data = await preview(id, key);
            expect(data?.[0]?.match?.rating).toBe(91);
            const first = { index: 0, id, replace: false, previous: 91 };
            const second = {
                index: 1,
                id: other,
                replace: false,
                previous: null,
            };
            const third = {
                index: 2,
                id: archive,
                replace: false,
                previous: null,
            };
            const apply = (picks: Parameters<typeof applyImport>[2]) =>
                applyImport(id, key, picks);
            expect(await applyImport(other, key, [second])).toBeNull();
            expect(await apply([first, second])).toBeNull();
            expect(await apply([second, third])).toBeNull();
            expect(await apply([second, { ...second, index: 0 }])).toBeNull();
            expect(
                await apply([{ ...first, previous: 90, replace: true }]),
            ).toBeNull();
            const picks = [{ ...first, replace: true }, second];
            expect(await applyImport(id, key, picks, 0, [])).toBeNull();
            expect(
                await applyImport(id, key, picks, 0, ["unknown"]),
            ).toBeNull();
            expect(
                await applyImport(id, key, picks, 1, ["archived"]),
            ).toBeNull();
            const save = () => applyImport(id, key, picks, 0, ["archived"]);
            expect(
                (await Promise.all([save(), save()])).filter(Boolean),
            ).toEqual([{ imported: 2 }]);
            expect(
                (
                    await db.execute(
                        sql`SELECT rating,favorite,heard FROM user_library_item WHERE user_id=${id} AND release_group_id=${id}`,
                    )
                ).rows,
            ).toEqual([{ rating: 0, favorite: true, heard: true }]);
            expect(
                (
                    await db.execute(
                        sql`SELECT heard,wanted,rating FROM user_library_item WHERE user_id=${id} AND release_group_id=${other}`,
                    )
                ).rows,
            ).toEqual([{ heard: false, wanted: true, rating: null }]);
            expect(
                (
                    await db.execute(
                        sql`SELECT id FROM user_activity WHERE user_id=${id}`,
                    )
                ).rows,
            ).toEqual([]);
            expect(await preview(id, key)).toBeNull();
            expect((await appliedBatch(id, key))?.map((m) => m.id)).toEqual([
                id,
                other,
            ]);
            expect(await appliedBatch(other, key)).toBeNull();
            expect(
                (
                    await db.execute(
                        sql`select id from diary_entry where user_id=${id}`,
                    )
                ).rows,
            ).toEqual([]);
            await db.execute(
                sql`update album_import set expires_at=now() where id=${key}`,
            );
            expect(await appliedBatch(id, key)).toBeNull();
            expect(
                (
                    await db.execute(
                        sql`SELECT rows, choices, skip_summary FROM album_import WHERE id=${key}`,
                    )
                ).rows,
            ).toEqual([
                { rows: [], choices: {}, skip_summary: { archived: 1 } },
            ]);
        } finally {
            await db.execute(sql`DELETE FROM "user" WHERE id=${id}`);
            await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
        }
    },
);

import { expect, test } from "bun:test";
import { db, sql } from "@melolist/db";
import { refreshAlbumCredits } from "./credit-roles";
import { saveSharedCredits } from "./album-credits";

const url = process.env.TEST_DATABASE_URL;
const isolated =
    !!url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

test.skipIf(!isolated)(
    "Classify a joint credit from the album roles and discard stale evidence",
    async () => {
        const id = crypto.randomUUID();
        const a = crypto.randomUUID();
        const b = crypto.randomUUID();
        const c = crypto.randomUUID();
        const save = (partner: string, joinphrase = " & ") =>
            saveSharedCredits(db, {
                id,
                title: "Album",
                "primary-type": "Album",
                "artist-credit": [
                    { name: "A", artist: { id: a, name: "A" }, joinphrase },
                    { name: "B", artist: { id: partner, name: "B" } },
                ],
            });
        const read = async () =>
            (
                await db.execute(
                    sql`SELECT artists, presenter, producer_only FROM catalog_album_credit WHERE group_mbid=${id}`,
                )
            ).rows[0];
        const binding = (
            n: number,
            person: string | null,
            role: "P162" | "P175",
        ) => ({
            group: { value: id },
            album: { value: "http://www.wikidata.org/entity/Q123" },
            artist: { value: "http://www.wikidata.org/entity/Q" + n },
            ...(person ? { mbid: { value: person } } : {}),
            role: { value: "http://www.wikidata.org/prop/direct/" + role },
        });
        const production = [binding(1, a, "P162"), binding(2, b, "P175")];
        const refresh = async (rows: ReturnType<typeof binding>[]) => {
            await db.execute(
                sql`UPDATE catalog_album_credit SET checked_at=NULL WHERE group_mbid=${id}`,
            );
            await refreshAlbumCredits(async (url) => {
                expect(new URL(url).searchParams.get("query")).toContain(id);
                return Response.json({ results: { bindings: rows } });
            });
            return (await read())?.producer_only;
        };
        try {
            await save(b);
            expect(await refresh(production)).toEqual([a]);
            await save(b);
            expect((await read())?.producer_only).toEqual([a]);
            await db.execute(
                sql`UPDATE catalog_album_credit SET checked_at=NULL WHERE group_mbid=${id}`,
            );
            await expect(
                refreshAlbumCredits(
                    async () => new Response(null, { status: 503 }),
                ),
            ).rejects.toThrow();
            await expect(
                refreshAlbumCredits(async () =>
                    Response.json({ results: { bindings: [] } }),
                ),
            ).rejects.toThrow();
            expect((await read())?.producer_only).toEqual([a]);
            expect(
                await refresh([...production, binding(1, a, "P175")]),
            ).toEqual([]);
            expect(await refresh([binding(1, a, "P162")])).toEqual([]);
            expect(await refresh([binding(2, b, "P175")])).toEqual([]);
            expect(
                await refresh([...production, binding(3, null, "P175")]),
            ).toEqual([]);
            expect(
                await refresh([...production, binding(1, c, "P162")]),
            ).toEqual([]);
            expect(
                await refresh([...production, binding(1, "invalid", "P162")]),
            ).toEqual([]);
            expect(
                await refresh([
                    ...production,
                    {
                        ...binding(2, b, "P175"),
                        album: { value: "http://www.wikidata.org/entity/Q456" },
                    },
                ]),
            ).toEqual([]);
            expect(
                await refresh([binding(2, b, "P162"), binding(1, a, "P175")]),
            ).toEqual([b]);
            await save(c);
            expect((await read())?.producer_only).toBeNull();
            await refreshAlbumCredits(async () => {
                await save(b, " presents ");
                return Response.json({
                    results: {
                        bindings: [
                            binding(1, a, "P175"),
                            binding(3, c, "P162"),
                        ],
                    },
                });
            });
            expect(await read()).toEqual({
                artists: [a, b],
                presenter: a,
                producer_only: null,
            });
            await save(b, " feat. ");
            expect(await read()).toBeUndefined();
        } finally {
            await db.execute(
                sql`DELETE FROM catalog_album_credit WHERE group_mbid=${id}`,
            );
        }
    },
);

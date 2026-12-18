import { test, expect } from "bun:test";
import { db, sql } from "@melolist/db";
import { albumGenres, artistServices, saveMetadata } from "./metadata";
import { health } from "./catalog-health";
import { cachedPreview } from "./enrich";

test("album genres require positive genre votes, merge duplicates and rank by support", () => {
    const genre_mbid = crypto.randomUUID();
    expect(
        albumGenres([
            { tag: " Rock ", count: 2, genre_mbid },
            { tag: "rock", count: 1, genre_mbid },
            { tag: "trip hop", count: 4, genre_mbid },
            { tag: "loved", count: 99 },
            { tag: "rap", count: 0, genre_mbid },
            { tag: "a/b", count: 1, genre_mbid },
        ]),
    ).toEqual(["trip hop", "rock"]);
});
test("only unambiguous provider artist IDs for this credit are retained", () => {
    const artist_mbid = crypto.randomUUID();
    const credits: Parameters<typeof artistServices>[0] = [
        {
            artist_mbid: "other",
            rels: { link: "https://www.deezer.com/artist/1" },
        },
        {
            artist_mbid,
            rels: {
                link: "https://www.deezer.com/artist/1069",
                x: "https://music.apple.com/artist/x/45",
                y: "https://music.apple.com/artist/y/44",
                z: "https://www.deezer.com.example.com/artist/2",
                bad: "https://tidal.com/album/3",
            },
        },
    ];
    expect(artistServices(credits, artist_mbid)).toEqual({ deezer: "1069" });
});
test("cached editions cannot bypass the enrichment size limit or match another title", () => {
    const edition = {
        id: crypto.randomUUID(),
        title: "Été",
        media: [
            {
                position: 1,
                "track-count": 1,
                tracks: [{ position: 1, title: "test" }],
            },
        ],
    };
    expect(cachedPreview("été", edition)).toBe(edition);
    expect(cachedPreview("other", edition)).toBeUndefined();
    expect(
        cachedPreview("été", {
            ...edition,
            media: Array(41).fill(edition.media[0]),
        }),
    ).toBeUndefined();
});

const url = process.env.TEST_DATABASE_URL;
test.skipIf(
    !url ||
        url !== process.env.DATABASE_URL ||
        !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname),
)(
    "metadata enrichment persists only album tags and the dashboard counts studio gaps",
    async () => {
        const base = "https://cache.test",
            id = crypto.randomUUID();
        const before = await health(base, 25);
        try {
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${id},'Example')`,
            );
            await db.execute(sql`INSERT INTO release_group(id,musicbrainz_id,artist_id,title,primary_artist_credit,cover_art_url,release_type)
 VALUES(${id},${id},${id},'Studio','Example',${base + "/cover"},'album')`);
            const row = { id, mbid: id, artist: null, cover: base + "/cover" };
            await saveMetadata(row, {
                tag: {
                    release_group: [{ genre_mbid: id, tag: "Jazz", count: 3 }],
                },
                release_group: { caa_release_mbid: id },
            });
            await saveMetadata(row, undefined);
            expect(
                (
                    await db.execute(
                        sql`SELECT genres,cover_edition FROM catalog_album_metadata WHERE album_id=${id}`,
                    )
                ).rows,
            ).toEqual([{ genres: ["jazz"], cover_edition: id }]);
            const after = await health(base, 25);
            expect(after.tagged).toBe(Number(before.tagged) + 1);
            expect(after.tracks_missing).toBe(
                Number(before.tracks_missing) + 1,
            );
            expect(after.ready).toBe(before.ready);
            expect(after.covers_pending).toBe(before.covers_pending);
            expect(after.portraits_missing).toBe(
                Number(before.portraits_missing) + 1,
            );
        } finally {
            await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
        }
    },
);

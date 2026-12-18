import { test, expect } from "bun:test";
import { db, sql } from "@melolist/db";
import { popularity, saveChartSongs } from "./audience";
import { budgets, importCount, saveAlbum, shortlist } from "./enrich";
import { bestEdition } from "./tracklists";

test("unique audience outranks repeated plays and trend is a tie-breaker", () => {
    expect(popularity(29000, 1490000)).toBeGreaterThan(
        popularity(4800, 48000000, true),
    );
    expect(popularity(4800, 48000000)).toBe(popularity(4800, 4800 * 35));
    expect(popularity(0, 1000000, true)).toBe(0);
    expect(popularity(100, 300, true)).toBeGreaterThan(popularity(100, 300));
});

test("album import override leaves both backfills unchanged and respects the kill switch", () => {
    for (const invalid of [undefined, "-5", "1.5", "0"])
        expect(budgets(invalid, "500")).toEqual({ albums: 0, backfill: 0 });
    expect(budgets("200", undefined)).toEqual({ albums: 200, backfill: 200 });
    expect(budgets("999", undefined)).toEqual({ albums: 250, backfill: 250 });
    expect(budgets("200", "500")).toEqual({ albums: 500, backfill: 200 });
    expect(budgets("200", "1000")).toEqual({ albums: 500, backfill: 200 });
    expect(budgets("200", "0")).toEqual({ albums: 0, backfill: 200 });
});

test("album batches scale up without exceeding either remaining limit", () => {
    expect(importCount(200, 20, 236)).toBe(2);
    expect(importCount(500, 90, 236)).toBe(5);
    expect(importCount(500, 498, 236)).toBe(2);
    expect(importCount(500, 500, 236)).toBe(0);
    expect(importCount(200, 240, 236)).toBe(0);
    expect(importCount(500, 0, 9999)).toBe(1);
    expect(importCount(500, 0, 10000)).toBe(0);
    let attempts = 0;
    for (let i = 0; i < 120; i++)
        attempts += importCount(500, attempts, 236 + attempts);
    expect(attempts).toBe(500);
});
function sample() {
    return {
        id: crypto.randomUUID(),
        title: "One",
        status: "Official",
        media: [
            {
                position: 1,
                "track-count": 1,
                tracks: [
                    {
                        position: 1,
                        title: "First",
                        recording: { id: crypto.randomUUID() },
                    },
                ],
            },
        ],
    };
}
test("a complete standard pressing wins and incomplete and unofficial editions are rejected", () => {
    const r = sample();
    const short = sample();
    short.media[0]!["track-count"] = 2;
    expect(bestEdition([short, { ...r, status: "Bootleg" }])).toBeUndefined();
    expect(bestEdition([{ ...r, title: "One (Deluxe)" }, r])).toBe(r);
});
const url = process.env.TEST_DATABASE_URL;
const isolated =
    url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
test.skipIf(!isolated)(
    "preview import is atomic and repeatable and records resolve locally",
    async () => {
        if (
            !(
                await db.execute(
                    sql`SELECT to_regclass('mb_catalog.album') present`,
                )
            ).rows[0]?.present
        )
            return;
        const artist = crypto.randomUUID(),
            id = crypto.randomUUID(),
            edition = sample(),
            base = "https://images.example.com";
        const rid = edition.media[0]!.tracks[0]!.recording.id;
        try {
            await db.execute(
                sql`INSERT INTO mb_catalog.artist(mbid,name,popularity) VALUES(${artist},'Example',1)`,
            );
            await db.execute(
                sql`INSERT INTO mb_catalog.album(mbid,artist_mbid,issued,title,kind,editions) VALUES(${id},${artist},current_date,'One','album',1)`,
            );
            await db.execute(
                sql`INSERT INTO catalog_audience(kind,mbid,score,listeners) VALUES('album',${id},99,200)`,
            );
            expect((await shortlist(base, 1))[0]?.mbid).toBe(id);
            await expect(saveAlbum(id, base + "/a.webp")).rejects.toThrow(
                "Missing edition",
            );
            expect(
                (
                    await db.execute(
                        sql`SELECT id FROM release_group WHERE musicbrainz_id=${id}`,
                    )
                ).rows.length,
            ).toBe(0);
            await db.execute(
                sql`INSERT INTO catalog_audience(kind,mbid,score,listeners) VALUES('recording',${rid},10,200)`,
            );
            const candidate = {
                artist,
                album: "One",
                title: "First",
                mbid: rid,
            };
            expect(
                await saveChartSongs([{ ...candidate, album: "Wrong" }]),
            ).toBe(0);
            expect(await saveChartSongs([candidate])).toBe(1);
            const first = (
                await db.execute(
                    sql`SELECT recording_id FROM chart_recording WHERE album_mbid=${id}`,
                )
            ).rows[0]!;
            await saveAlbum(id, base + "/a.webp", edition);
            const actual = (
                await db.execute(
                    sql`SELECT recording_id FROM release_track WHERE recording_mbid=${rid}`,
                )
            ).rows[0]!;
            expect(actual.recording_id).toBe(first.recording_id);
            await saveAlbum(id, base + "/b.webp", edition);
            expect((await shortlist(base, 1))[0]?.mbid).not.toBe(id);
            const { rows } =
                await db.execute(sql`SELECT g.cover_art_url,t.title FROM release_group g JOIN release r ON r.release_group_id=g.id
           JOIN release_medium m ON m.release_id=r.id JOIN release_track t ON t.medium_id=m.id
           JOIN recording b ON b.id=t.recording_id WHERE g.musicbrainz_id=${id}`);
            expect(rows).toEqual([
                { cover_art_url: base + "/a.webp", title: "First" },
            ]);
        } finally {
            await db.execute(
                sql`DELETE FROM artist WHERE musicbrainz_id=${artist}`,
            );
            await db.execute(
                sql`DELETE FROM recording WHERE id IN (SELECT recording_id FROM catalog_identifier WHERE external_id=${rid})`,
            );
            await db.execute(
                sql`DELETE FROM catalog_audience WHERE mbid IN (${id},${rid})`,
            );
            await db.execute(
                sql`DELETE FROM mb_catalog.album WHERE mbid=${id}`,
            );
            await db.execute(
                sql`DELETE FROM mb_catalog.artist WHERE mbid=${artist}`,
            );
        }
    },
);

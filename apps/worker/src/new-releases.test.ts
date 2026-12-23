import { test, expect } from "bun:test";
import {
    candidates,
    verified,
    verifyBatches,
    saveNewReleases,
} from "./new-releases";
import { db, sql } from "@melolist/db";

const artist = crypto.randomUUID();
const id = crypto.randomUUID();
const today = "2026-03-01";
const row = {
    artist_mbids: [artist],
    release_group_mbid: id,
    release_date: today,
    release_group_primary_type: "Album",
    caa_id: 100,
};
const group = {
    id,
    title: "An album",
    "artist-credit": [
        { name: "Artist", artist: { name: "Artist", id: artist } },
    ],
    "first-release-date": today,
    "primary-type": "Album",
};
const batch = candidates([row], today);

test("only released, dated albums with artwork qualify, once per group", () => {
    const others = [
        { release_date: "2026-02-29" },
        { release_date: "2026-03-02" },
        { release_date: "2026-02-14" },
        { release_date: "2026-02" },
        { release_group_primary_type: "EP" },
        { artist_mbids: [] },
        { caa_id: 0 },
    ].map((fields) => ({
        ...row,
        release_group_mbid: crypto.randomUUID(),
        ...fields,
    }));
    expect(candidates([...others, row, row], today).map((p) => p.id)).toEqual([
        id,
    ]);
});
test("a recent edition cannot pass off an old album, live set or unrelated artist as a new release", () => {
    expect(verified(batch, [group], today)).toHaveLength(1);
    expect(
        verified(
            batch,
            [
                { ...group, "first-release-date": "1992-11-15" },
                { ...group, "secondary-types": ["Live"] },
                { ...group, title: "An album (Expanded Edition)" },
                { ...group, id: crypto.randomUUID() },
                { ...group, "artist-credit": [] },
            ],
            today,
        ),
    ).toHaveLength(0);
});

const url = process.env.TEST_DATABASE_URL;
test.skipIf(
    !url ||
        url !== process.env.DATABASE_URL ||
        !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname),
)(
    "daily refresh is repeatable without listeners and preserves local edits and the last good selection",
    async () => {
        const date = new Date().toISOString().slice(0, 10);
        const partner = crypto.randomUUID();
        const picks = verified(
            [{ artist, id, date, listeners: 750 }],
            [
                {
                    ...group,
                    "first-release-date": date,
                    "artist-credit": [
                        { ...group["artist-credit"][0]!, joinphrase: " & " },
                        {
                            name: "Partner",
                            artist: { name: "Partner", id: partner },
                            joinphrase: " feat. ",
                        },
                        {
                            name: "Guest",
                            artist: { name: "Guest", id: crypto.randomUUID() },
                        },
                    ],
                },
            ],
            date,
        );
        try {
            await saveNewReleases(picks);
            await db.execute(
                sql`UPDATE release_group SET title='Edited' WHERE musicbrainz_id=${id}`,
            );
            await saveNewReleases(picks);
            await expect(saveNewReleases([])).rejects.toThrow();
            const { rows } = await db.execute(
                sql`SELECT title,artist_listeners FROM release_group g JOIN catalog_new_release n ON n.release_group_id=g.id WHERE g.musicbrainz_id=${id}`,
            );
            expect(rows).toEqual([{ title: "Edited", artist_listeners: 750 }]);
            expect(
                (
                    await db.execute(
                        sql`SELECT artists FROM catalog_album_credit WHERE group_mbid=${id}`,
                    )
                ).rows,
            ).toEqual([{ artists: [artist, partner] }]);
        } finally {
            await db.execute(
                sql`DELETE FROM catalog_album_credit WHERE group_mbid=${id}`,
            );
            await db.execute(
                sql`DELETE FROM artist WHERE musicbrainz_id=${artist}`,
            );
        }
    },
);

test("an unavailable first batch does not hide verified results or retry successful batches", async () => {
    const other = Array.from({ length: 25 }, () => ({
        id: crypto.randomUUID(),
        date: today,
        artist,
        listeners: 50,
    }));
    const calls: string[] = [];
    const result = await verifyBatches(
        [...other, { id, date: today, artist, listeners: 1 }],
        today,
        async (query) => {
            calls.push(query);
            if (!query.includes(id))
                throw Object.assign(new Error("Busy"), { status: 503 });
            return { count: 1, offset: 0, "release-groups": [group] };
        },
        async () => {},
    );
    expect(result.incomplete).toBe(true);
    expect(result.picks.map((p) => p.id)).toEqual([id]);
    expect(calls.filter((q) => q.includes(id))).toHaveLength(1);
    expect(calls).toHaveLength(4);
});

test("direct lookup during search outages requires an official released edition", async () => {
    const busy = async () => {
        throw Object.assign(new Error("Busy"), { status: 503 });
    };
    const run = (status: string) =>
        verifyBatches(
            [{ id, artist, listeners: 10, date: today }],
            today,
            busy,
            async () => {},
            async () => ({
                ...group,
                releases: [
                    {
                        id: crypto.randomUUID(),
                        title: group.title,
                        date: today,
                        status,
                    },
                ],
            }),
        );
    expect((await run("Official")).picks.map((p) => p.id)).toEqual([id]);
    await expect(run("Bootleg")).rejects.toThrow("Busy");
});

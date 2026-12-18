import { test, expect } from "bun:test";
import { db, sql } from "@melolist/db";
import { cachedEdition, savePreview, missingAlbums } from "./tracklists";

function sample(rid: string) {
    return {
        release_group: { name: "Album" },
        recording: {
            release_mbid: crypto.randomUUID(),
            mediums: [
                {
                    position: 1,
                    format: "CD",
                    tracks: [
                        {
                            name: "Track",
                            position: 1,
                            recording_mbid: rid,
                            length: 173000,
                        },
                    ],
                },
            ],
        },
    };
}

test("cached editions preserve recording IDs, reject gaps and never infer identity by title", () => {
    const id = crypto.randomUUID();
    const input = sample(id);
    const edition = cachedEdition(input);
    expect(edition?.id).toBe(input.recording.release_mbid);
    expect(edition?.media?.[0]?.tracks?.[0]?.recording?.id).toBe(id);
    const track = input.recording.mediums[0]!.tracks[0]!;
    track.position = 2;
    expect(cachedEdition(input)).toBeUndefined();
    track.position = 1;
    track.recording_mbid = "";
    expect(cachedEdition(input)).toBeUndefined();
});

const url = process.env.TEST_DATABASE_URL;
test.skipIf(
    !url ||
        url !== process.env.DATABASE_URL ||
        !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname),
)(
    "two albums share a permanent recording and a rating, another performance remains distinct",
    async () => {
        const artist = crypto.randomUUID(),
            shared = crypto.randomUUID(),
            live = crypto.randomUUID();
        try {
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${artist},'Example')`,
            );
            await db.execute(sql`INSERT INTO "user"(id,name,email,email_verified,created_at,updated_at)
            VALUES(${artist},'Example',${artist + "@example.org"},true,now(),now())`);
            for (const recording of [shared, shared, live]) {
                const group = crypto.randomUUID();
                await db.execute(sql`INSERT INTO release_group(musicbrainz_id,artist_id,title,primary_artist_credit)
                VALUES(${group},${artist},'Album','Example')`);
                const edition = cachedEdition(sample(recording))!;
                expect(await savePreview(group, edition)).toBe(true);
                expect(await savePreview(group, edition)).toBe(false);
            }
            await db.execute(
                sql`INSERT INTO user_track_rating (user_id,recording_mbid,rating) VALUES(${artist},${shared},85)`,
            );
            const { rows } =
                await db.execute(sql`SELECT count(DISTINCT r.release_group_id)::int AS albums,
            count(DISTINCT t.recording_id)::int AS recordings, count(u.rating)::int AS rated
            FROM release_track t JOIN release_medium m ON m.id=t.medium_id JOIN release r ON r.id=m.release_id
            LEFT JOIN user_track_rating u ON u.recording_id=t.recording_id AND u.user_id=${artist}
            WHERE t.recording_mbid IN (${shared},${live})`);
            expect(rows).toEqual([{ albums: 3, recordings: 2, rated: 2 }]);
        } finally {
            await db.execute(sql`DELETE FROM "user" WHERE id=${artist}`);
            await db.execute(sql`DELETE FROM artist WHERE id=${artist}`);
            await db.execute(
                sql`DELETE FROM recording WHERE id IN (SELECT recording_id FROM catalog_identifier WHERE external_id IN (${shared},${live}))`,
            );
        }
    },
);

test.skipIf(
    !url ||
        url !== process.env.DATABASE_URL ||
        !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname),
)(
    "a small batch makes progress on new releases and earlier failures, then reuses spare slots",
    async () => {
        const artist = crypto.randomUUID(),
            newest = crypto.randomUUID(),
            older = crypto.randomUUID(),
            other = crypto.randomUUID();
        const previous = await missingAlbums(10000, []);
        try {
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${artist},'Example')`,
            );
            await db.execute(sql`INSERT INTO release_group(musicbrainz_id,artist_id,title,primary_artist_credit,releases_status)
            VALUES(${newest},${artist},'New','Example','pending'),(${older},${artist},'Old','Example','failed'),(${other},${artist},'Other','Example','failed')`);
            await db.execute(
                sql`INSERT INTO catalog_new_release SELECT id,5 FROM release_group WHERE musicbrainz_id=${newest}`,
            );
            const first = await missingAlbums(2, previous);
            expect(first[0]).toBe(newest);
            expect(first[1] === older || first[1] === other).toBe(true);
            expect(
                (await missingAlbums(2, [...previous, newest])).sort(),
            ).toEqual([older, other].sort());
        } finally {
            await db.execute(sql`DELETE FROM artist WHERE id=${artist}`);
        }
    },
);

import { test, expect } from "bun:test";
import { db, sql } from "@melolist/db";
import { directory, publicPage, sitemap } from "./public";

const url = process.env.TEST_DATABASE_URL;
const isolated =
    !!url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

test.skipIf(!isolated)(
    "Tracks A–Z and the track page agree on duration and public scores, including zero",
    async () => {
        const id = crypto.randomUUID();
        try {
            await db.execute(sql`INSERT INTO "user"(id,name,username,email,email_verified,created_at,updated_at)
                VALUES(${id},'Test',${id.slice(0, 12)},${id + "@example.test"},true,now(),now())`);
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES (${id},'Test')`,
            );
            await db.execute(sql`INSERT INTO release_group(id,artist_id,title,primary_artist_credit)
                VALUES (${id},${id},'Example','Test')`);
            await db.execute(
                sql`INSERT INTO release(id,release_group_id,title) VALUES (${id},${id},'Example')`,
            );
            await db.execute(
                sql`INSERT INTO release_medium(id,release_id,position) VALUES (${id},${id},1)`,
            );
            await db.execute(
                sql`INSERT INTO recording(id,title,length_ms) VALUES (${id},${"! " + id},178000)`,
            );
            await db.execute(sql`INSERT INTO release_track(medium_id,position,title,recording_id,length_ms)
                VALUES (${id},1,${"! " + id},${id},178000)`);
            await db.execute(
                sql`INSERT INTO user_track_rating(user_id,recording_id,rating) VALUES (${id},${id},0)`,
            );
            const entry = async () =>
                (await directory("track", 1))?.entries.find(
                    (row) => row.id === id,
                );
            const scores = { count: 1, average: 0 };
            expect(await entry()).toMatchObject({ ms: 178000, ...scores });
            expect(await publicPage("track", id)).toMatchObject({
                track: { ms: 178000, scores },
            });
            await db.execute(sql`INSERT INTO release_track(id,medium_id,position,title,recording_id,length_ms)
                VALUES (${id},${id},2,'Reprise',${id},178000)`);
            const repeat = await publicPage("track", id, 0, 1, id);
            expect(repeat).toMatchObject({
                track: {
                    scores,
                    sequence: [
                        { current: false, position: 1 },
                        { current: true, position: 2 },
                    ],
                },
            });
            await db.execute(
                sql`UPDATE "user" SET email_verified=false WHERE id=${id}`,
            );
            expect(await entry()).toMatchObject({ count: 0, average: null });
        } finally {
            await db.execute(sql`DELETE FROM "user" WHERE id=${id}`);
            await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
            await db.execute(sql`DELETE FROM recording WHERE id=${id}`);
        }
    },
);

test.skipIf(!isolated)(
    "Classify the full catalogue before paging either section",
    async () => {
        const id = crypto.randomUUID();
        try {
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES (${id},'Large discography')`,
            );
            await db.execute(sql`INSERT INTO release_group (artist_id,title,primary_artist_credit,release_type,first_release_date)
   SELECT ${id},'Disc '||n,'Test','album', date '1990-01-01'+n FROM generate_series(1,805) n`);
            const first = await publicPage("artist", id);
            expect(first).toMatchObject({
                mainCount: 805,
                mainPages: 23,
                mainPage: 1,
                otherCount: 0,
            });
            if (!first || !("other" in first)) throw Error("Missing artist");
            expect(first.albums).toHaveLength(36);
            const last = await publicPage("artist", id, 0, 23);
            if (!last || !("other" in last)) throw Error("Missing last page");
            expect(last.albums).toHaveLength(13);
            expect(last.albums.at(-1)?.title).toBe("Disc 805");
            expect(await publicPage("artist", id, 0, 24)).toBeNull();
        } finally {
            await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
        }
    },
);
test.skipIf(!isolated)(
    "A verified duplicate keeps both original links but only one main card",
    async () => {
        const artist = crypto.randomUUID(),
            a = crypto.randomUUID(),
            b = crypto.randomUUID(),
            c = crypto.randomUUID();
        try {
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES (${artist},'Example')`,
            );
            await db.execute(sql`INSERT INTO release_group (id,musicbrainz_id,artist_id,title,primary_artist_credit,release_type,first_release_date)
 VALUES (${a},${a},${artist},'Record','A','album','2020-05-01'),
 (${b},${b},${artist},'Record','A','album','2020-05-01'),
 (${c},${c},${artist},'Record','A','album','2021-05-01')`);
            await db.execute(sql`INSERT INTO catalog_album_evidence(mbid,duplicate_key)
 VALUES (${a},${a}),(${b},${a}),(${c},${a})`);
            const result = await publicPage("artist", artist, 1);
            if (!result || !("other" in result)) throw Error("Missing artist");
            expect(result.albums.map((r) => r.id)).toEqual([
                [a, b].sort()[0]!,
                c,
            ]);
            expect(result.other.map((r) => r.id)).toEqual([[a, b].sort()[1]!]);
        } finally {
            await db.execute(
                sql`DELETE FROM catalog_album_evidence WHERE duplicate_key=${a}`,
            );
            await db.execute(sql`DELETE FROM artist WHERE id=${artist}`);
        }
    },
);

test.skipIf(!isolated)(
    "Only producers without a performing credit move to Other releases, regardless of credit order",
    async () => {
        const a = crypto.randomUUID();
        const b = crypto.randomUUID();
        const duet = crypto.randomUUID();
        const produced = crypto.randomUUID();
        const reversed = crypto.randomUUID();
        try {
            await db.execute(sql`INSERT INTO artist(id,musicbrainz_id,name) VALUES
                (${a},${a},'First'),(${b},${b},'Second')`);
            await db.execute(sql`INSERT INTO release_group(musicbrainz_id,artist_id,title,primary_artist_credit,release_type) VALUES
                (${produced},${a},'Production','First & Second','album'),
                (${reversed},${b},'Reversed','Second & First','album'),
                (${duet},${b},'Duet','Second & First','album')`);
            await db.execute(sql`INSERT INTO catalog_album_credit(group_mbid,artists,producer_only) VALUES
                (${produced},ARRAY[${a},${b}]::uuid[],ARRAY[${a}]::uuid[]),
                (${reversed},ARRAY[${b},${a}]::uuid[],ARRAY[${a}]::uuid[]),
                (${duet},ARRAY[${b},${a}]::uuid[],'{}')`);
            const first = await publicPage("artist", a, 1);
            if (!first || !("other" in first))
                throw new Error("Missing artist page");
            expect(first.albums.map((r) => r.title)).toEqual(["Duet"]);
            expect(first.other.map((r) => r.title).sort()).toEqual([
                "Production",
                "Reversed",
            ]);
            expect(first.otherCount).toBe(2);
            const second = await publicPage("artist", b);
            if (!second || !("other" in second))
                throw new Error("Missing artist page");
            expect(second.albums.map((r) => r.title).sort()).toEqual([
                "Duet",
                "Production",
                "Reversed",
            ]);
            expect(second.otherCount).toBe(0);
        } finally {
            await db.execute(
                sql`DELETE FROM catalog_album_credit WHERE group_mbid IN (${produced},${reversed},${duet})`,
            );
            await db.execute(sql`DELETE FROM artist WHERE id IN (${a},${b})`);
        }
    },
);

test.skipIf(!isolated)(
    "Public pages and sitemaps exclude retired lists and respect review and profile visibility",
    async () => {
        const id = crypto.randomUUID();
        const handle = "seo" + id.slice(0, 8);
        async function visible(kind: string, expected: boolean) {
            const key = kind === "listener" ? handle : id;
            const result = await publicPage(kind, key);
            expect(Boolean(result)).toBe(expected);
            const map = await sitemap(kind, 1);
            expect(
                map &&
                    "items" in map &&
                    map.items?.some((row) => row.id === key),
            ).toBe(expected);
            if (result)
                expect(JSON.stringify(result)).not.toContain("@example.test");
        }
        try {
            await db.execute(sql`INSERT INTO "user"(id,name,username,email,email_verified,created_at,updated_at)
        VALUES(${id},'Secret',${handle},${id + "@example.test"},false,now(),now())`);
            await db.execute(
                sql`INSERT INTO user_profile("userId","isPrivate") VALUES(${id},false)`,
            );
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${id},'Example')`,
            );
            await db.execute(
                sql`INSERT INTO release_group(id,artist_id,title,primary_artist_credit) VALUES(${id},${id},'Record','Example')`,
            );
            await db.execute(
                sql`INSERT INTO user_library_item(user_id,release_group_id,heard,rating) VALUES(${id},${id},true,90)`,
            );
            await db.execute(
                sql`INSERT INTO user_review(id,user_id,release_group_id,body,rating) VALUES(${id},${id},${id},'An excellent record',85)`,
            );
            await db.execute(
                sql`INSERT INTO music_list(id,user_id,name) VALUES(${id},${id},'My list')`,
            );
            await db.execute(
                sql`INSERT INTO music_list_item(list_id,release_group_id) VALUES(${id},${id})`,
            );
            const scores = async (count: number) => {
                const page = await publicPage("album", id);
                expect(page).toMatchObject({
                    album: { votes: count, rating: count ? 9 : null },
                });
            };
            await scores(0);
            await visible("listener", false);
            await visible("review", false);
            await db.execute(
                sql`UPDATE "user" SET email_verified=true WHERE id=${id}`,
            );
            await visible("listener", true);
            await scores(1);
            await visible("review", true);
            await db.execute(
                sql`UPDATE music_list SET published=true WHERE id=${id}`,
            );
            expect(await publicPage("list", id)).toBeNull();
            expect(await sitemap("list", 1)).toBeNull();
            expect(await publicPage("community", "")).not.toHaveProperty(
                "lists",
            );
            expect(await publicPage("listener", handle)).not.toHaveProperty(
                "lists",
            );
            await db.execute(
                sql`UPDATE user_library_item SET archived=true WHERE user_id=${id}`,
            );
            await scores(0);
            await visible("review", false);
            // A historical published list alone cannot put a profile in the sitemap.
            const profiles = await sitemap("listener", 1);
            expect(
                profiles &&
                    "items" in profiles &&
                    profiles.items?.some((r) => r.id === handle),
            ).toBeFalse();
            await db.execute(
                sql`UPDATE user_library_item SET archived=false WHERE user_id=${id}`,
            );
            await db.execute(
                sql`UPDATE user_profile SET "isPrivate"=true WHERE "userId"=${id}`,
            );
            await scores(0);
            for (const kind of ["listener", "review"])
                await visible(kind, false);
            expect(
                JSON.stringify(await publicPage("community", "")),
            ).not.toContain(handle);
        } finally {
            await db.execute(sql`DELETE FROM "user" WHERE id=${id}`);
            await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
        }
    },
);

test.skipIf(!isolated)(
    "Public discographies defer secondary releases and paginate without gaps",
    async () => {
        const id = crypto.randomUUID();
        try {
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${id},'Large catalogue')`,
            );
            await db.execute(sql`INSERT INTO release_group (artist_id,title,primary_artist_credit,release_type)
    SELECT ${id},'Single '||n,'Test','single' FROM generate_series(1,37) n`);
            const page = (n: number) =>
                publicPage("artist", id, n) as Promise<{
                    other: { id: string }[];
                    otherCount: number;
                    albums: unknown[];
                } | null>;
            expect((await page(0))?.other.length).toBe(36);
            await db.execute(
                sql`INSERT INTO release_group (artist_id,title,primary_artist_credit,release_type) VALUES(${id},'Studio','Test','album')`,
            );
            const first = await page(0);
            expect(first?.albums).toHaveLength(1);
            expect(first?.other).toHaveLength(0);
            expect(first?.otherCount).toBe(37);
            const all = [...(await page(1))!.other, ...(await page(2))!.other];
            expect(new Set(all.map((r) => r.id)).size).toBe(37);
            expect(await page(3)).toBeNull();
        } finally {
            await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
        }
    },
);

test.skipIf(!isolated)(
    "Only active bootleg editions move an album to Other releases before selecting originals",
    async () => {
        const artist = crypto.randomUUID();
        try {
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${artist},'Example')`,
            );
            await db.execute(sql`WITH albums AS (
                INSERT INTO release_group (artist_id,title,primary_artist_credit,release_type,first_release_date)
                SELECT ${artist},title,'Example','album',issued::date
                FROM (VALUES ('Record','2001-01-01'),('Record (Deluxe Edition)','2002-01-01'),
                    ('Mixed','2003-01-01'),('The Bootleg Series','2004-01-01'),
                    ('Unknown','2005-01-01'),('Uncached','2006-01-01')) g(title,issued)
                RETURNING id,title
            ) INSERT INTO release (release_group_id,title,status,removed_at,merged_into_id)
                SELECT a.id,a.title,e.status::release_status,e.removed,e.merged FROM albums a
                JOIN (VALUES ('Record','bootleg',NULL,NULL), ('Record','official',now(),NULL),
                    ('Record','official',NULL,gen_random_uuid()),('Mixed','bootleg',NULL,NULL),
                    ('Mixed','official',NULL,NULL),('Record (Deluxe Edition)','official',NULL,NULL),
                    ('The Bootleg Series','official',NULL,NULL),('Unknown',NULL,NULL,NULL)
                ) e(title,status,removed,merged) USING (title)`);
            const page = await publicPage("artist", artist);
            expect(page).toMatchObject({
                albums: [
                    { title: "Record (Deluxe Edition)" },
                    { title: "Mixed" },
                    { title: "The Bootleg Series" },
                    { title: "Unknown" },
                    { title: "Uncached" },
                ],
                otherCount: 1,
            });
            expect(await publicPage("artist", artist, 1)).toMatchObject({
                other: [{ title: "Record", isMainAlbum: false }],
            });
        } finally {
            await db.execute(sql`DELETE FROM artist WHERE id=${artist}`);
        }
    },
);

test.skipIf(!isolated)(
    "An album with bootlegs needs an official edition even when it also has promos or pseudo-releases",
    async () => {
        const id = crypto.randomUUID();
        try {
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${id},'Example')`,
            );
            await db.execute(sql`WITH albums AS (
                INSERT INTO release_group (artist_id,title,primary_artist_credit,release_type)
                SELECT ${id},title,'Example','album'
                FROM (VALUES ('Promo'),('Uncertain'),('Promo and tape'),('Pseudo and tape'),('Released')) g(title)
                RETURNING id,title
            ) INSERT INTO release (release_group_id,title,status)
                SELECT a.id,a.title,e.status::release_status FROM albums a
                JOIN (VALUES ('Promo','promotion'),('Promo','promotion'),
                    ('Uncertain','promotion'),('Uncertain',NULL),
                    ('Promo and tape','bootleg'),('Promo and tape','promotion'),
                    ('Pseudo and tape','pseudo-release'),('Pseudo and tape','bootleg'),
                    ('Released','bootleg'),('Released','promotion'),('Released','official')
                ) e(title,status) USING (title)`);
            expect(await publicPage("artist", id)).toMatchObject({
                albums: [{ title: "Released" }, { title: "Uncertain" }],
                otherCount: 3,
            });
            expect(await publicPage("artist", id, 1)).toMatchObject({
                other: [
                    { title: "Promo" },
                    { title: "Promo and tape" },
                    { title: "Pseudo and tape" },
                ],
            });
        } finally {
            await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
        }
    },
);

test.skipIf(!isolated)(
    "Imported statuses cover unopened albums while a known official edition from either source keeps a mixed group eligible",
    async () => {
        const id = crypto.randomUUID();
        const cold = crypto.randomUUID();
        const mixed = crypto.randomUUID();
        const updated = crypto.randomUUID();
        try {
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${id},'Example')`,
            );
            await db.execute(sql`INSERT INTO catalog_bootleg_group(mbid,bootleg_only)
                VALUES (${cold},true),(${mixed},false),(${updated},true)`);
            await db.execute(sql`WITH albums AS (
                INSERT INTO release_group (musicbrainz_id,artist_id,title,primary_artist_credit,release_type)
                VALUES (${cold},${id},'Unopened','Example','album'),
                    (${mixed},${id},'Mixed','Example','album'),
                    (${updated},${id},'New pressing','Example','album')
                RETURNING id,title
            ) INSERT INTO release(release_group_id,title,status)
                SELECT id,title,CASE WHEN title='Mixed' THEN 'bootleg' ELSE 'official' END::release_status
                FROM albums WHERE title<>'Unopened'`);
            expect(await publicPage("artist", id, 1)).toMatchObject({
                albums: [{ title: "Mixed" }, { title: "New pressing" }],
                other: [{ title: "Unopened", isMainAlbum: false }],
                otherCount: 1,
            });
            await db.execute(sql`INSERT INTO release(release_group_id,title,status)
                SELECT id,'Radio promo','promotion' FROM release_group WHERE musicbrainz_id=${cold}`);
            expect(await publicPage("artist", id, 1)).toMatchObject({
                other: [{ title: "Unopened", isMainAlbum: false }],
            });
        } finally {
            await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
            await db.execute(
                sql`DELETE FROM catalog_bootleg_group WHERE mbid IN (${cold},${mixed},${updated})`,
            );
        }
    },
);

test.skipIf(!isolated)(
    "Directories use public sitemap entries, including ties across pages",
    async () => {
        const id = crypto.randomUUID();
        try {
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${id},'Directory test')`,
            );
            await db.execute(sql`INSERT INTO release_group (artist_id,title,primary_artist_credit,release_type,first_release_date)
            SELECT ${id},'! '||${id},'Directory test','album','2001-01-01' FROM generate_series(1,63)`);
            const first = await directory("album", 1);
            expect(first?.entries.length).toBe(60);
            const ids = [];
            for (let page = 1; page <= first!.pages; page++) {
                const result = await directory("album", page);
                ids.push(...result!.entries.map((r) => r.id));
            }
            expect(new Set(ids).size).toBe(first!.total);
            expect(await directory("album", first!.pages + 1)).toBeNull();
            expect(await directory("listener", 1)).toBeNull();
            expect(await directory("track", -1)).toBeNull();
            const map = await sitemap("album", 1);
            if (first!.total <= 2000 && map && "items" in map)
                expect(new Set(ids)).toEqual(
                    new Set(map.items!.map((r) => r.id)),
                );
            await db.execute(
                sql`UPDATE artist SET removed_at=now() WHERE id=${id}`,
            );
            expect((await directory("album", 1))?.total ?? 0).toBe(
                first!.total - 63,
            );
        } finally {
            await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
        }
    },
);

test.skipIf(!isolated)(
    "Discover and New releases share recent picks and exclude repeats, removed records and unselected albums",
    async () => {
        const artist = crypto.randomUUID();
        try {
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${artist},'Fresh')`,
            );
            await db.execute(sql`WITH albums AS (
            INSERT INTO release_group(artist_id,title,primary_artist_credit,release_type,first_release_date,cover_art_url,removed_at)
            SELECT ${artist},title,'Fresh','album',current_date-age,'cover',CASE WHEN title='Removed' THEN now() END FROM
            (VALUES('Unselected',0),('Removed',0),('Future',-1),('Pick',1),('Repeat',2),('Expired',28)) AS test(title, age)
            RETURNING id,title
        ) INSERT INTO catalog_new_release SELECT id,100000000 FROM albums WHERE title<>'Unselected'`);
            for (const kind of ["discover", "new-releases"]) {
                const data = await publicPage(kind, "");
                const rows =
                    data &&
                    ("recent" in data
                        ? data.recent
                        : "albums" in data
                          ? data.albums
                          : []);
                expect(
                    rows
                        ?.filter((r) => r.artistId === artist)
                        .map((r) => ("title" in r ? r.title : undefined)),
                ).toEqual(["Pick"]);
            }
            await db.execute(
                sql`UPDATE release_group SET removed_at=now() WHERE artist_id=${artist} AND title IN ('Pick','Repeat')`,
            );
            expect(
                JSON.stringify(await publicPage("new-releases", "")),
            ).not.toContain(artist);
        } finally {
            await db.execute(sql`DELETE FROM artist WHERE id=${artist}`);
        }
    },
);

test.skipIf(!isolated)(
    "genre charts require several artists and distinct publicly rated album sets",
    async () => {
        const user = crypto.randomUUID(),
            artists = [user, crypto.randomUUID(), crypto.randomUUID()];
        const genre = "test-" + user;
        try {
            await db.execute(sql`INSERT INTO "user"(id,name,username,email,email_verified,created_at,updated_at)
 VALUES(${user},'Example',${"test" + user.slice(0, 8)},${user + "@example.test"},true,now(),now())`);
            for (const id of artists)
                await db.execute(
                    sql`INSERT INTO artist(id,name) VALUES(${id},'Example')`,
                );
            for (let i = 0; i < 5; i++) {
                const id = crypto.randomUUID();
                await db.execute(sql`INSERT INTO release_group(id,artist_id,title,primary_artist_credit,release_type)
 VALUES(${id},${artists[i % 3]},'Example','Artist','album')`);
                await db.execute(
                    sql`INSERT INTO catalog_album_metadata(album_id,genres) VALUES(${id},ARRAY[${genre},${genre + " duplicate"}])`,
                );
                await db.execute(
                    sql`INSERT INTO user_library_item(user_id,release_group_id,heard,rating) VALUES(${user},${id},true,90)`,
                );
            }
            const page = await publicPage("charts", "genre/" + genre);
            expect(page && "albums" in page && page.albums?.length).toBe(5);
            expect(
                await publicPage("charts", "genre/" + genre + " duplicate"),
            ).toBeNull();
            await db.execute(
                sql`INSERT INTO user_profile("userId","isPrivate") VALUES(${user},true)`,
            );
            expect(await publicPage("charts", "genre/" + genre)).toBeNull();
        } finally {
            await db.execute(sql`DELETE FROM "user" WHERE id=${user}`);
            for (const id of artists)
                await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
        }
    },
);

test.skipIf(!isolated)(
    "rank only with ten supported albums in this view and share equal places",
    async () => {
        const id = crypto.randomUUID();
        const chart = async (key: string) => {
            const result = await publicPage("charts", key);
            return (
                result as { albums: { votes: number; rank: number | null }[] }
            ).albums;
        };
        try {
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${id},'Example')`,
            );
            await db.execute(sql`INSERT INTO "user"(id,name,username,email,email_verified,created_at,updated_at)
                SELECT ${id}::text||n,'Rater',${id.slice(0, 8)}::text||n,${id}::text||n||'@example.test',true,now(),now()
                FROM generate_series(1,5) n`);
            await db.execute(sql`WITH albums AS (
                INSERT INTO release_group(artist_id,title,primary_artist_credit,release_type,first_release_date)
                SELECT ${id},n::text,'Example','album',make_date(CASE WHEN n<=9 THEN 1980 ELSE 1981 END,1,1)
                FROM generate_series(1,11) n RETURNING id,title
            ) INSERT INTO user_library_item(user_id,release_group_id,heard,rating)
                SELECT ${id}::text||n,albums.id,true,CASE WHEN title IN ('1','2') THEN 100 ELSE 85 END
                FROM albums CROSS JOIN generate_series(1,5) n WHERE title<>'11' OR n=1`);
            const ranked = await chart("decade/1980");
            expect(ranked).toHaveLength(10);
            expect(ranked.slice(0, 3).map((a) => a.rank)).toEqual([1, 1, 3]);
            expect(ranked.every((a) => a.votes >= 5)).toBe(true);
            const year = await chart("year/1980");
            expect(year).toHaveLength(9);
            expect(year.every((a) => a.rank === null)).toBe(true);
            await db.execute(
                sql`INSERT INTO user_profile("userId","isPrivate") VALUES(${id + "5"},true)`,
            );
            const sparse = await chart("decade/1980");
            expect(sparse).toHaveLength(11);
            expect(sparse.every((a) => a.rank === null)).toBe(true);
            expect(await publicPage("discover", "")).toMatchObject({
                albums: expect.arrayContaining([
                    expect.objectContaining({ rank: null }),
                ]),
            });
        } finally {
            await db.execute(
                sql`DELETE FROM "user" WHERE starts_with(id,${id})`,
            );
            await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
        }
    },
);

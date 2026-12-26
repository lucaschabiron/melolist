import { expect, test } from "bun:test";
import { discography, type DiscographyRow } from "./discography";

function album(
    title: string,
    firstReleaseDate: string | null,
    editions?: number,
): DiscographyRow {
    return {
        title,
        musicbrainzId: null,
        firstReleaseDate,
        editions,
        releaseType: "album",
        secondaryTypes: [],
    };
}
const main = (rows: DiscographyRow[]) =>
    discography(rows, true).map((r) => r.title);

test("small catalogues keep independent and newly issued albums in chronological order", () => {
    const rows = [
        album("Later", "2020-06-08", 1),
        album("Undated", null, 1),
        album("Earlier", "2020-06-07", 180),
    ];
    expect(main(rows)).toEqual(["Earlier", "Later"]);
    expect(main([rows[1]!])).toEqual(["Undated"]);
    expect(discography(rows, false).at(-1)?.title).toBe("Undated");
    expect(rows[0]?.title).toBe("Later");
    expect(main(rows.map((r) => ({ ...r, editions: undefined })))).toEqual([
        "Earlier",
        "Later",
    ]);
});
test("preserve the only available version, or prefer its earlier original", () => {
    const original = album("Record", "2019-08-03", 1);
    const variants = [
        album("Record (Deluxe Edition)", "2020-01-01", 1),
        album("Record - 2022 Remaster", "2022-01-01", 1),
    ];
    expect(main([original, ...variants])).toEqual(["Record"]);
    expect(main(variants)).toHaveLength(2);
    expect(
        main([original, album("Record - Part Two", "2020-05-01", 1)]),
    ).toHaveLength(2);
    expect(main([album("Record", "2024-01-01"), ...variants])).toHaveLength(3);
});
test("use types, edition counts and release timing for noisy catalogues regardless of artist or title", () => {
    const rows = [
        album("A", "1997-01-01", 20),
        album("B", "1997-02-01", 7),
        album("C", "1997-04-01", 20),
        {
            ...album("D", "1999-01-01", 7),
            releaseType: "soundtrack",
            secondaryTypes: ["Soundtrack"],
        },
        album("E", "2000-01-01", 24),
        album("F", "2001-01-01", 20),
        album("G", "2002-01-01", 1),
        album("H", "2003-01-01", 1),
        album("I", "2004-01-01", 1),
        album("J", new Date().getUTCFullYear() + "-01-01", 1),
        { ...album("K", "2005-01-01", 140), releaseType: "compilation" },
        { ...album("L", "2006-01-01", 150), secondaryTypes: ["Live"] },
        {
            ...album("M", "2007-01-01", 160),
            releaseType: "soundtrack",
            secondaryTypes: ["Soundtrack", "Remix"],
        },
    ];
    const expected = ["A", "C", "D", "E", "F", "J"];
    expect(main(rows)).toEqual(expected);
    const full = discography([...rows].reverse(), false);
    expect(full).toHaveLength(rows.length);
    expect(full.filter((r) => r.isMainAlbum).map((r) => r.title)).toEqual(
        expected,
    );
    const renamed = rows.map((r, i) => ({
        ...r,
        title: "Title " + i,
        musicbrainzId: String(i),
    }));
    expect(discography(renamed, true).map((r) => r.firstReleaseDate)).toEqual(
        discography(rows, true).map((r) => r.firstReleaseDate),
    );
});

test("bootlegs cannot make a small catalogue crowded or become its only main album", () => {
    const regular = [
        album("A", "1990-01-01", 20),
        album("B", "1991-01-01", 20),
        album("C", "1992-01-01", 20),
        album("D", "1993-01-01", 20),
        album("E", "1994-01-01", 1),
        album("F", "1995-01-01", 1),
        album("G", "1996-01-01", 1),
    ];
    const tape = { ...album("Tape", "1997-01-01", 20), bootlegOnly: true };
    expect(main([...regular, tape])).toEqual([
        "A",
        "B",
        "C",
        "D",
        "E",
        "F",
        "G",
    ]);
    expect(main([tape])).toEqual([]);
    const [listed] = discography([tape], false);
    expect(listed).toMatchObject({ title: "Tape", isMainAlbum: false });
    expect(listed).not.toHaveProperty("bootlegOnly");
});

const url = process.env.TEST_DATABASE_URL;
const isolated =
    !!url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

test.skipIf(!isolated)(
    "Member discographies keep shared ratings and separate secondary credits, bootlegs and promotions",
    async () => {
        const { db, sql, account, user } = await import("@melolist/db");
        const { auth } = await import("../../lib/auth");
        const { catalogController } = await import("./index");
        const id = crypto.randomUUID();
        const email = id + "@example.test";
        const password = crypto.randomUUID();
        try {
            await db.insert(user).values({
                id,
                name: "Listener",
                email,
                emailVerified: true,
            });
            await db.insert(account).values({
                id,
                accountId: id,
                userId: id,
                providerId: "credential",
                password: await (await auth.$context).password.hash(password),
            });
            const login = await auth.api.signInEmail({
                body: { email, password },
                asResponse: true,
            });
            const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
            const read = async (suffix = "") => {
                const response = await catalogController.handle(
                    new Request(
                        "http://localhost/catalog/artists/" +
                            id +
                            "/release-groups" +
                            suffix,
                        { headers: { cookie } },
                    ),
                );
                expect(response.status).toBe(200);
                return (await response.json()).releaseGroups;
            };
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${id},'Example')`,
            );
            await db.execute(sql`INSERT INTO release_group (id,artist_id,title,primary_artist_credit,release_type,first_release_date)
                VALUES (${id},${id},'Dated','Example','album',current_date),
                    (gen_random_uuid(),${id},'Undated','Example','album',NULL)`);
            await db.execute(sql`INSERT INTO release (release_group_id,title,status)
                VALUES (${id},'First','bootleg'), (${id},'Second','bootleg')`);
            expect(await read("?canonical=true")).toMatchObject([
                { title: "Undated", isMainAlbum: true },
            ]);
            expect(await read()).toMatchObject([
                { title: "Dated", isMainAlbum: false },
                { title: "Undated", isMainAlbum: true },
            ]);
            await db.execute(sql`INSERT INTO release (release_group_id,title,status)
                VALUES (${id},'Radio promo','promotion')`);
            expect(await read("?canonical=true")).toMatchObject([
                { title: "Undated", isMainAlbum: true },
            ]);
            await db.execute(sql`INSERT INTO release (release_group_id,title,status)
                VALUES (${id},'Original','official')`);
            expect(await read("?canonical=true")).toMatchObject([
                { title: "Dated", isMainAlbum: true },
            ]);
            await db.execute(
                sql`UPDATE artist SET musicbrainz_id=${id} WHERE id=${id}`,
            );
            await db.execute(
                sql`UPDATE release_group SET musicbrainz_id=${id} WHERE id=${id}`,
            );
            await db.execute(sql`INSERT INTO release_group (musicbrainz_id,artist_id,title,primary_artist_credit,release_type,first_release_date)
                VALUES (gen_random_uuid(),${id},'Sampler','Example','album',current_date)`);
            await db.execute(sql`INSERT INTO release(release_group_id,title,status)
                SELECT id,title,'promotion' FROM release_group WHERE artist_id=${id} AND title='Sampler'`);
            const joint = crypto.randomUUID();
            await db.execute(sql`WITH partner AS (
                INSERT INTO artist(id,name) VALUES (${joint},'Partner') RETURNING id
            ) INSERT INTO release_group (musicbrainz_id,artist_id,title,primary_artist_credit,release_type,first_release_date)
              SELECT id,id,'Joint','Partner & Example','album',current_date FROM partner`);
            try {
                await db.execute(sql`INSERT INTO catalog_album_credit(group_mbid,artists,presenter)
                   VALUES (${id},ARRAY[${id},${joint}]::uuid[],${id}),
                          (${joint},ARRAY[${joint},${id}]::uuid[],NULL)`);
                await db.execute(sql`INSERT INTO user_library_item(user_id,release_group_id,heard,rating)
                    SELECT ${id},id,true,85 FROM release_group WHERE musicbrainz_id=${joint}`);
                expect(await read("?canonical=true")).toMatchObject([
                    {
                        title: "Joint",
                        isMainAlbum: true,
                        myRating: 8.5,
                        libraryStatus: "Listened",
                    },
                ]);
                expect(await read("?type=album")).toMatchObject([
                    { title: "Dated", isMainAlbum: false },
                    { title: "Joint", isMainAlbum: true },
                    { title: "Sampler", isMainAlbum: false },
                    { title: "Undated", isMainAlbum: false },
                ]);
            } finally {
                await db.execute(
                    sql`DELETE FROM catalog_album_credit WHERE group_mbid IN (${id},${joint})`,
                );
                await db.execute(
                    sql`DELETE FROM user_library_item WHERE user_id=${id}`,
                );
                await db.execute(sql`DELETE FROM artist WHERE id=${joint}`);
            }
        } finally {
            await db.execute(sql`DELETE FROM "user" WHERE id=${id}`);
            await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
        }
    },
);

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

import { expect, test } from "bun:test";
import { discography, type DiscographyRow } from "./discography";

const album: DiscographyRow = {
    musicbrainzId: "de208292-8db5-3aed-a14a-b37a84d8c521",
    title: "Please Please Me",
    releaseType: "album",
    secondaryTypes: [],
    firstReleaseDate: "1963-03-22",
};
test("core discography includes film albums and leaves regional albums available in the full list", () => {
    const id = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";
    const film = {
        ...album,
        musicbrainzId: "0d44e1cb-c6e0-3453-8b68-4d2082f05421",
        title: "Help!",
        releaseType: "soundtrack",
        secondaryTypes: ["Soundtrack"],
        firstReleaseDate: "1965-08-06",
    };
    const regional = {
        ...album,
        musicbrainzId: "c2c696fc-6beb-3dfb-bb15-7bb021ebeb5d",
        title: "Meet The Beatles!",
        firstReleaseDate: "1964-01-20",
    };
    const rows = [film, regional, album];
    expect(discography(id, rows, true).map((r) => r.title)).toEqual([
        album.title,
        film.title,
    ]);
    expect(discography(id, rows, false).map((r) => r.isMainAlbum)).toEqual([
        true,
        false,
        true,
    ]);
    expect(rows[0]).toBe(film);
});
test("use full release dates, keep single-edition albums and hide repackagings when the original exists", () => {
    const rows = [
        "First (Deluxe Edition)",
        "First",
        "Second",
        "Second - 2022 Remaster",
        "Third",
        "Live at the Bowl",
        "First Demos",
    ].map((title, i) => ({
        ...album,
        title,
        musicbrainzId: String(i),
        firstReleaseDate:
            i === 4 ? null : i === 1 ? "2021-06-08" : "2021-06-09",
        editions: 1,
    }));
    const titles = (list: DiscographyRow[]) =>
        discography("artist", list, true).map((r) => r.title);
    expect(titles(rows)).toEqual(["First", "Second"]);
    expect(titles([rows[0]!])).toEqual(["First (Deluxe Edition)"]);
    expect(titles([rows[4]!])).toEqual(["Third"]);
    expect(discography("artist", rows, false).at(-1)?.title).toBe("Third");
});

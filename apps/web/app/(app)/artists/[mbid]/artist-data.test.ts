import { test, expect } from "bun:test";
import {
    categoryOf,
    cover,
    normalize,
    sortDiscography,
    type Release,
} from "./artist-data";
const album: Release = {
    musicbrainzId: "abcd",
    title: "Álbum",
    releaseType: "album",
    secondaryTypes: null,
    firstReleaseDate: "2002-01-01",
    coverArtUrl: null,
    editions: 10,
};
test("keep non-studio releases out of the album filter", () => {
    expect(categoryOf(album)).toBe("album");
    expect(categoryOf({ ...album, secondaryTypes: ["Remix"] })).toBe("other");
    expect(categoryOf({ ...album, releaseType: "live" })).toBe("live");
    expect(normalize(" Ál-büm ")).toBe("album");
});
test("keep undated releases last, distinguish rating zero and preserve original order", () => {
    const earlier = {
        ...album,
        firstReleaseDate: "1996-01-01",
        editions: 3,
        myRating: 0,
    };
    const undated = { ...album, firstReleaseDate: null, editions: 2 };
    const items = [undated, album, earlier];
    expect(sortDiscography(items, "oldest")).toEqual([earlier, album, undated]);
    expect(sortDiscography(items, "newest")).toEqual([album, earlier, undated]);
    expect(sortDiscography(items, "editions")[0]).toBe(album);
    expect(sortDiscography(items, "rating")[0]).toBe(earlier);
    expect(items[0]).toBe(undated);
});
test("use thumbnails for archive art and preserve cached covers", () => {
    expect(cover(album)).toEndWith("/front-500");
    const cached = "https://images.example.com/covers/abcd.webp";
    expect(cover({ ...album, coverArtUrl: cached })).toBe(cached);
});

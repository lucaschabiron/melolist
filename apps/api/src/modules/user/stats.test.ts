import { expect, test } from "bun:test";
import { libraryStats } from "./stats";

test("includes zero scores, omits unrated scores and counts the entire library", () => {
    const album = {
        artistId: "1",
        artistName: "A",
        firstReleaseDate: "1999-02-13",
        rating: null,
        releaseType: "album",
    };
    const stats = libraryStats([
        ...Array(101).fill(album),
        { ...album, rating: 0, firstReleaseDate: null },
        { ...album, rating: 84, releaseType: "ep" },
        { ...album, rating: 100, artistId: "2", artistName: "B" },
    ]);
    expect(stats.ratingDistribution.filter(Boolean)).toEqual([1, 1, 1]);
    expect(stats.ratingDistribution[0]).toBe(1);
    expect(stats.ratingDistribution[17]).toBe(1);
    expect(stats.ratingDistribution[20]).toBe(1);
    expect(stats.topArtists[0]).toEqual({ label: "A", count: 103 });
    expect(stats.byDecade).toEqual([
        { label: "1990s", count: 103 },
        { label: "Unknown", count: 1 },
    ]);
    expect(stats.byType[1]).toEqual({ label: "ep", count: 1 });
});

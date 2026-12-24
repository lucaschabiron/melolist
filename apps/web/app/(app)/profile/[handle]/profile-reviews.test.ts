import { expect, test } from "bun:test";
import { afterReviewDeletion } from "./profile-reviews";

const earlier = {
    id: "b",
    rating: 7,
    body: "Earlier",
    tags: [],
    isMain: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    releaseGroup: {
        mbid: "album",
        title: "Record",
        primaryArtistCredit: "Artist",
        artistMbid: null,
        year: null,
        coverArtUrl: null,
    },
};
const main = {
    ...earlier,
    id: "c",
    rating: 9,
    body: "Current",
    isMain: true,
    createdAt: "2026-02-01T00:00:00.000Z",
};

test("editing the promoted review will update the album with its own rating", () => {
    const remaining = afterReviewDeletion([main, earlier], main);
    expect(remaining).toEqual([{ ...earlier, rating: 7, isMain: true }]);
    expect(earlier.isMain).toBe(false);
});

test("promotion follows the album's server order even across repeated removals", () => {
    const other = {
        ...earlier,
        id: "d",
        releaseGroup: { ...earlier.releaseGroup, mbid: "other" },
    };
    const tied = { ...earlier, id: "a", rating: 10 };
    const items = afterReviewDeletion([main, other, earlier, tied], main);
    expect(items).toEqual([other, { ...earlier, isMain: true }, tied]);
    expect(afterReviewDeletion(items, items[1]!)).toEqual([
        other,
        { ...tied, isMain: true },
    ]);
});

test("deleting a secondary or last review does not promote another review", () => {
    const oldest = { ...earlier, id: "a" };
    expect(afterReviewDeletion([main, earlier, oldest], earlier)).toEqual([
        main,
        oldest,
    ]);
    expect(afterReviewDeletion([main], main)).toEqual([]);
});

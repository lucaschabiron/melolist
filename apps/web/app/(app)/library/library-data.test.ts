import { expect, test } from "bun:test";
import {
    ratingBins,
    ratingInterval,
    collection,
    copyCounts,
    diaryLink,
    hasReviewOrDiaryEntry,
    initial,
    stats,
    art,
    type Item,
} from "./library-data";

const debut: Item = {
    id: "a",
    title: "Debut",
    artist: "Björk",
    artistMbid: "artist",
    mbid: "abc",
    cover: null,
    type: "album",
    released: "1993-07-05",
    rating: 9.4,
    status: "loved",
    owned: true,
    added: "2025-03-01",
    updated: "2025-04-04",
    listened: "2025-04-03",
};
const post: Item = {
    ...debut,
    id: "b",
    title: "Post",
    released: "1995-06-13",
    rating: 0,
    added: "2025-04-01",
    updated: "2025-04-02",
    listened: null,
    owned: false,
};
const unknown: Item = {
    ...post,
    id: "c",
    title: "A / B",
    released: null,
    artist: "Other",
    artistMbid: null,
    rating: null,
    status: "backlog",
    type: "ep",
};
const items = [unknown, post, debut];

test("cleared scores alone do not lock Listened on the album or in the library", () => {
    const at = "2025-01-02T12:00:00Z";
    const item = {
        ...unknown,
        status: "listened" as const,
        heard: true,
        wanted: false,
        favorite: false,
        archived: false,
        copies: {},
        reviewed: false,
        plays: 0,
    };
    const album = {
        libraryItem: { ...item, listenedAt: null },
        ratingChanges: [{ at, previous: 7, rating: null }],
        reviews: [],
        mainReview: null,
        history: [],
    };
    expect(hasReviewOrDiaryEntry(album)).toBeFalse();
    expect(hasReviewOrDiaryEntry(item)).toBeFalse();

    const review = { id: "r", body: "Good", rating: 7, tags: [], createdAt: at };
    expect(hasReviewOrDiaryEntry({ ...album, reviews: [review] })).toBeTrue();
    expect(hasReviewOrDiaryEntry({ ...item, reviewed: true })).toBeTrue();
    const listen = { id: "l", at, note: null };
    expect(hasReviewOrDiaryEntry({ ...album, history: [listen] })).toBeTrue();
    expect(hasReviewOrDiaryEntry({ ...item, plays: 1 })).toBeTrue();
    expect(
        hasReviewOrDiaryEntry({
            ...album,
            libraryItem: { ...album.libraryItem, listenedAt: at },
        }),
    ).toBeTrue();
    expect(hasReviewOrDiaryEntry({ ...item, listened: at })).toBeTrue();
});

test("combine accent-insensitive library search, status, decade, rating and ownership", () => {
    expect(
        collection(
            items,
            {
                ...initial,
                query: "bjork 1993 deb",
                type: "album",
                owned: true,
                status: "loved",
                rating: "high",
                decade: "1990s",
            },
            "updated",
        ),
    ).toEqual([debut]);
    expect(
        collection(
            items,
            { ...initial, rating: "unrated", query: "a/b" },
            "updated",
        ),
    ).toEqual([unknown]);
    expect(
        collection(
            items,
            { ...initial, status: "backlog", owned: true },
            "added",
        ),
    ).toHaveLength(0);
    expect(
        collection(items, { ...initial, decade: "2000s" }, "oldest"),
    ).toHaveLength(0);
});
test("sorting keeps missing dates and ratings last and preserves zero ratings", () => {
    expect(collection(items, initial, "lowest")).toEqual([
        post,
        debut,
        unknown,
    ]);
    expect(collection(items, initial, "newest")).toEqual([
        post,
        debut,
        unknown,
    ]);
    expect(collection(items, initial, "oldest")).toEqual([
        debut,
        post,
        unknown,
    ]);
    expect(collection(items, initial, "highest")).toEqual([
        debut,
        post,
        unknown,
    ]);
    expect(collection(items, initial, "listened")[0]).toBe(debut);
    expect(collection(items, initial, "updated")[0]).toBe(debut);
    expect(collection(items, initial, "added").at(-1)).toBe(debut);
    expect(items[0]).toBe(unknown);
});
test("count artists once and exclude unrated releases from the mean", () => {
    expect(stats(items)).toMatchObject({
        artists: 2,
        average: "4.7",
        counts: { all: 3, loved: 2, backlog: 1 },
    });
    expect(stats([]).average).toBeNull();
    expect(
        art({
            ...debut,
            cover: "https://coverartarchive.org/release-group/abc/front",
        }),
    ).toEndWith("/front-500");
    expect(
        art({ ...post, cover: "https://images.example.com/covers/b.webp" }),
    ).toEndWith("/b.webp");
});

test("the rating chart uses precise ranges including the upper endpoint", () => {
    expect(
        ratingBins([0, null, 8, 8.9, 9, 10].map((rating) => ({ rating }))),
    ).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 2, 2]);
    expect(ratingInterval(8)).toBe("8–8.9");
    expect(ratingInterval(9)).toBe("9–10");
});

test("album diary links filter by the local group and allow returning to all entries", () => {
    expect(diaryLink("local-id")).toBe("/library?view=diary&album=local-id");
    expect(diaryLink()).toBe("/library?view=diary");
});

test("Collection counts distinct releases separately from physical, digital and unspecified copies", () => {
    expect(
        copyCounts([
            { copies: { cd: 1, vinyl: 2, digital: 1 } },
            { copies: { cassette: 1, digital: 2, other: 2 } },
        ]),
    ).toEqual({ releases: 2, physical: 4, digital: 3, other: 2 });
});
test("opening a rating interval returns the same albums as the bar, including zero and ten", () => {
    const list = [
        debut,
        post,
        unknown,
        { ...debut, id: "d", rating: 10 },
        { ...debut, id: "e", rating: 8.9 },
    ];
    const bins = ratingBins(list);
    for (const [i, count] of bins.entries()) {
        const items = collection(
            list,
            { ...initial, rating: String(i) },
            "highest",
        );
        expect(items).toHaveLength(count);
    }
    expect(
        collection(list, { ...initial, rating: "9" }, "highest").map(
            (item) => item.rating,
        ),
    ).toEqual([10, 9.4]);
    expect(
        collection(list, { ...initial, rating: "0" }, "highest").map(
            (item) => item.rating,
        ),
    ).toEqual([0]);
});

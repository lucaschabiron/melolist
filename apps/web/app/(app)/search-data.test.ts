import { expect, test } from "bun:test";
import { arrange, fromLibrary, searchTerms, type Catalog } from "./search-data";

const people = {
    users: [{ handle: "radiohead", imageUrl: null, bio: "Hello" }],
};
const catalog: Catalog = {
    artists: [{ mbid: "a", name: "Radiohead", matchedAlias: "On a Friday" }],
    releaseGroups: [
        {
            mbid: "b",
            title: "Kid A",
            artistCredit: "Radiohead",
            releaseType: "album",
            secondaryTypes: [],
            firstReleaseDate: "2000-10-02",
            coverArtUrl: "https://coverartarchive.org/release-group/b/front",
        },
    ],
};

test("a handle or the Users filter skips the catalog, including invalid input", () => {
    expect(searchTerms(" @Radio_Moon ", "all")).toEqual({
        scope: "users",
        term: "radio_moon",
        user: "radio_moon",
        music: "",
    });
    expect(searchTerms("Radio.moon", "users").music).toBe("");
    expect(searchTerms("@me@example.test", "artists")).toMatchObject({
        user: "",
        music: "",
    });
    expect(searchTerms("@a", "all")).toMatchObject({ user: "", music: "" });
});

test("music filters skip users, and the original music query is preserved", () => {
    expect(searchTerms("BjÖrk", "all")).toMatchObject({
        music: "BjÖrk",
        user: "",
    });
    expect(searchTerms(" TEST ", "all")).toMatchObject({
        music: "TEST",
        user: "test",
    });
    expect(searchTerms("TEST", "artists").user).toBe("");
    expect(searchTerms("TEST", "releases").user).toBe("");
});

test("exact music beats a matching username and is only shown once", () => {
    const { top, sections } = arrange("radiohead", "all", catalog, people);
    expect(top?.href).toBe("/artists/a");
    expect(sections.flatMap((s) => s.results.map((r) => r.href))).toEqual([
        "/release-groups/b",
        "/profile/radiohead",
    ]);
    expect(
        arrange("on a friday", "artists", catalog).sections[0]?.results[0]
            ?.subtitle,
    ).toBe("Matched On a Friday");
});

test("an exact username outranks a partial artist match", () => {
    const partial = {
        ...catalog,
        artists: [{ mbid: "c", name: "Radiohead Tribute" }],
    };
    expect(arrange("RADIOHEAD", "all", partial, people).top?.href).toBe(
        "/profile/radiohead",
    );
    expect(arrange("radio", "all", partial, people).top?.kind).toBe("artists");
    expect(
        arrange("radio", "users", undefined, people).sections[0]?.results[0]
            ?.title,
    ).toBe("@radiohead");
});

test("combined queries respect release ranking and use thumbnail artwork", () => {
    const { top } = arrange("radiohead kid a", "all", {
        ...catalog,
        releasesFirst: true,
    });
    expect(top).toMatchObject({
        title: "Kid A",
        subtitle: "Radiohead · 2000",
        label: "Album",
        image: "https://coverartarchive.org/release-group/b/front-500",
    });
});

test("library shortcuts require a navigable release", () => {
    const group = {
        title: "Kid A",
        primaryArtistCredit: "Radiohead",
        coverArtUrl: null,
    };
    const picks = fromLibrary({
        items: [
            { releaseGroup: { ...group, mbid: null } },
            { releaseGroup: { ...group, mbid: "b" } },
        ],
    });
    expect(picks.map((r) => r.href)).toEqual(["/release-groups/b"]);
});

test("artist focus reserves niche results for individual filters", () => {
    const results = {
        ...catalog,
        topResults: [
            { kind: "artist", id: "a" },
            { kind: "song", id: "s" },
            { kind: "album", id: "b" },
        ] as NonNullable<Catalog["topResults"]>,
        artists: [...catalog.artists, { mbid: "b", name: "Radiohead Tribute" }],
        releaseGroups: [
            { ...catalog.releaseGroups[0]! },
            {
                ...catalog.releaseGroups[0]!,
                mbid: "c",
                artistCredit: "Tribute",
            },
        ],
        songs: [
            {
                id: "s",
                title: "Everything in Its Right Place",
                image: null,
                album: "Kid A",
                artist: "Radiohead",
            },
        ],
    };
    expect(
        arrange("radiohead", "all", results, people).mixed?.map((y) => y.href),
    ).toEqual(["/tracks/s", "/release-groups/b"]);
    for (const scope of ["artists", "releases"] as const)
        expect(
            arrange("radiohead", scope, results).sections[0]?.results.length,
        ).toBe(2);
});

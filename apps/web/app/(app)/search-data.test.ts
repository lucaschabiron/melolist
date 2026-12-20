import { discoverResults } from "../(public)/discover-results";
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
        "/albums/b",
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
    expect(picks.map((r) => r.href)).toEqual(["/albums/b"]);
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
    ).toEqual(["/tracks/s", "/albums/b"]);
    for (const scope of ["artists", "releases"] as const)
        expect(
            arrange("radiohead", scope, results).sections[0]?.results.length,
        ).toBe(2);
});

test("album results collect weaker tracks, keeping exact songs first and other editions separate", () => {
    const songs = ["1", "2", "3", "4", "5"].map((id) => ({
        id,
        title: "Song " + id,
        artist: "Radiohead",
        album: "Kid A",
        albumId: id === "5" ? "other" : "b",
        image: null,
    }));
    const tracks = songs.map(({ id }) => ({ id, kind: "song" as const }));
    const data: Catalog = {
        ...catalog,
        songs,
        topResults: [
            tracks[0]!,
            { kind: "album", id: "b" },
            ...tracks.slice(1),
        ],
    };
    const { top, mixed } = arrange("Song 1", "all", data);
    expect(top?.href).toBe("/tracks/1");
    expect(mixed?.map((r) => r.href)).toEqual(["/albums/b", "/tracks/5"]);
    expect(mixed?.[0]?.matches?.map((s) => s.id)).toEqual(["2", "3", "4"]);
    expect(arrange("Song 1", "songs", data).sections[0]?.results).toHaveLength(
        5,
    );
});

test("a missing album cannot swallow a ranked track", () => {
    const result = arrange("Kid A", "all", {
        artists: [],
        releaseGroups: [],
        songs: [
            {
                id: "s",
                title: "Song",
                artist: "Artist",
                album: "Kid A",
                albumId: "missing",
                image: null,
            },
        ],
        topResults: [
            { kind: "album", id: "missing" },
            { kind: "song", id: "s" },
        ],
    });
    expect(result.top?.href).toBe("/tracks/s");
});

test("both screens prefer exact artist names and aliases to handles, and resolve hits by kind and ID", () => {
    const artist = {
        name: "Radiohead",
        mbid: "a",
        id: "local",
        matchedAlias: "Thom",
    };
    const listeners = ["thom", "thompson", "radiohead"].map((handle) => ({
        handle,
        bio: null,
        imageUrl: null,
    }));
    const topResults: Catalog["topResults"] = [
        { kind: "artist", id: "local" },
        { kind: "album", id: "local" },
    ];
    const member = {
        artists: [artist],
        releaseGroups: [{ ...catalog.releaseGroups[0]!, id: "local" }],
        topResults,
    };
    const data = {
        artists: [artist],
        albums: [
            {
                id: "local",
                title: "Kid A",
                artist: "Radiohead",
                artistId: "local",
                date: null,
                image: null,
                kind: "album",
            },
        ],
        people: listeners,
        topResults,
    };
    for (const term of ["RADIOHEAD", "thom"]) {
        const overlay = arrange(term, "all", member, { users: listeners });
        expect(overlay.top?.href).toBe("/artists/local");
        expect(overlay.top?.subtitle).toBe("Matched Thom");
        expect(overlay.mixed?.map((r) => r.href)).toEqual(["/albums/local"]);
        const discover = discoverResults(data, term, "all");
        expect(discover.list.map((r) => r.kind)).toEqual(["artist", "album"]);
        expect(discover.listeners).toEqual([]);
    }
    expect(
        arrange("thompson", "all", member, { users: listeners }).top?.href,
    ).toBe("/profile/thompson");
    expect(
        discoverResults(data, "thompson", "all").listeners.map((r) => r.handle),
    ).toEqual(["thompson"]);
    expect(discoverResults(data, "thom", "listeners").listeners).toHaveLength(
        3,
    );
});

test("Discover groups the same weaker songs as the overlay and keeps every song in Tracks", () => {
    const songs = ["first", "second", "third"].map((id) => ({
        id,
        title: id,
        artist: "Artist",
        album: "Kid A",
        albumId: "b",
        image: null,
    }));
    const topResults: Catalog["topResults"] = [
        { kind: "song", id: "first" },
        { kind: "album", id: "b" },
        { kind: "song", id: "second" },
    ];
    const data = {
        albums: [
            {
                id: "b",
                title: "Kid A",
                artist: "Radiohead",
                artistId: "a",
                date: null,
                image: null,
                kind: "album",
            },
        ],
        songs,
        topResults,
    };
    const member = arrange("first", "all", { ...catalog, songs, topResults });
    const discover = discoverResults(data, "first", "all");
    expect(discover.list.map((r) => r.id)).toEqual(["first", "b"]);
    expect(discover.groups.get("b")?.map((s) => s.id)).toEqual([
        "second",
        "third",
    ]);
    expect(member.mixed?.[0]?.matches).toEqual(discover.groups.get("b"));
    expect(discoverResults(data, "first", "songs").list).toHaveLength(3);
});

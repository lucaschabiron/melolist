import { test, expect } from "bun:test";
import {
    closestLabel,
    rankResults,
    textRelevance,
    type Signals,
} from "./relevance";
const band = (name: string) => ({
    id: name,
    name,
    mbid: name,
    source: "local" as const,
    seeded: true,
    sortName: null,
    disambiguation: null,
    country: null,
});
const album = (title: string, name = "Radiohead") => ({
    id: title + name,
    mbid: title + name,
    title,
    artistCredit: name,
    artist: band(name),
    releaseType: "album" as const,
    secondaryTypes: [],
    coverArtUrl: null,
    firstReleaseDate: null,
    source: "local" as const,
    seeded: true,
});
test("suggestions require shared words or a close spelling and prefer the smallest edit", () => {
    const names = [
        "Midnight Orchestra",
        "Midnight Orchestral",
        "Orchard Music",
    ];
    expect(closestLabel("midnight orcestrul", names)).toBe(
        "Midnight Orchestral",
    );
    expect(closestLabel("orchestriall", ["Orchestral"])).toBe("Orchestral");
    expect(closestLabel("other music", names)).toBeUndefined();
    expect(closestLabel("xyz", names)).toBeUndefined();
});

const sample: Signals = {
    artists: [
        band("Radiohead Local"),
        band("Radiohead"),
        band("Radio"),
        band("The Beatles"),
    ],
    releaseGroups: [
        album("Multiplicity", "Radiohead Local"),
        album("In Rainbows"),
        album("The Bends"),
        album("Kid A"),
        album("The Beatles", "The Beatles"),
    ],
    artistWeights: new Map([
        ["Radiohead", 1154],
        ["The Beatles", 2020],
    ]),
    albumWeights: new Map([
        ["Kid ARadiohead", 100],
        ["The BeatlesThe Beatles", 200],
    ]),
};
test("rank all sources together, with exact matches above popular prefixes", () => {
    for (const [q, first] of [
        ["radio", "Radio"],
        ["radiohead", "Radiohead"],
        ["ra", "Radiohead"],
        ["radiohaed", "Radiohead"],
        ["beatles", "The Beatles"],
        ["the beatles", "The Beatles"],
    ] as const) {
        const result = rankResults(q, sample);
        expect(result.artists[0]?.name).toBe(first);
        expect(result.releasesFirst).toBeFalse();
    }
});
test("find the intended album in either order with partial words and spelling errors", () => {
    for (const [q, first] of [
        ["radiohed in rainbows", "In Rainbows"],
        ["radiohead rainbows", "In Rainbows"],
        ["The Bends — Radiohead", "The Bends"],
        ["radiohead kid", "Kid A"],
        ["in rainbos", "In Rainbows"],
    ] as const) {
        const result = rankResults(q, sample);
        expect(result.releaseGroups[0]?.title).toBe(first);
        expect(result.releasesFirst).toBeTrue();
    }
});
test("listeners break ties without overriding an exact title, and names retain their script", () => {
    const known = album("Home", "Second");
    const result = rankResults(
        "home",
        {
            artists: [],
            releaseGroups: [album("Home", "First"), known, album("Home Again")],
            albumWeights: new Map([["Home AgainRadiohead", 10000]]),
        },
        new Map([[known.id, 20]]),
    );
    expect(result.releaseGroups[0]).toBe(known);
    expect(textRelevance("Bjork", "Björk")).toBe(130);
    expect(textRelevance("acdc", "AC/DC")).toBe(130);
    expect(textRelevance("東京事変", "東京事変")).toBe(130);
    expect(textRelevance("カナ", "ガナ")).not.toBe(130);
});
test("Measured studio records outrank obscure exact-title releases", () => {
    const result = rankResults("Metallica", {
        artists: [band("Metallica"), band("Metallica Tribute")],
        albumAudience: new Map([
            ["Ride the LightningMetallica", 14],
            ["Master of PuppetsMetallica", 15],
        ]),
        releaseGroups: [
            album("Metallica", "Other"),
            album("Ride the Lightning", "Metallica"),
            album("Master of Puppets", "Metallica"),
        ],
    });
    expect(
        result.releaseGroups
            .slice(0, 2)
            .every((a) => a.artist?.name === "Metallica"),
    ).toBeTrue();
});

const song = (title: string, audience: number, by = "Radiohead") => ({
    id: title + by,
    title,
    artist: by,
    artistKey: by,
    album: "OK Computer",
    albumKey: "ok",
    studio: true,
    image: null,
    audience,
    albumAudience: 15,
});
const mixed: Signals = {
    artists: [
        band("Radiohead"),
        band("Radiohead Tribute"),
        band("Radiohead Orchestra"),
    ],
    releaseGroups: [
        album("OK Computer"),
        album("Radiohead", "Someone Else"),
        album("OK Computer (8-bit)", "Other"),
    ],
    albumAudience: new Map([["OK ComputerRadiohead", 15]]),
};
const tracks = [
    song("Airbag", 18.1),
    song("Karma Police", 18.9),
    song("Karma Police (Remastered)", 16),
    song("No Surprises", 18.5),
];
test("mixed ranking distinguishes popular songs, suppresses reissues, and keeps obscure category hits", () => {
    for (const q of ["radiohead", "radiohaed", "radiohe"]) {
        const r = rankResults(q, mixed, new Map(), tracks);
        expect(r.topResults[0]?.id).toBe("Radiohead");
        expect(r.topResults.find((x) => x.kind === "song")?.id).toBe(
            "Karma PoliceRadiohead",
        );
        expect(r.topResults.some((x) => x.kind === "album")).toBeTrue();
        expect(
            r.topResults.some(
                (x) =>
                    x.id.includes("Tribute") || x.id.includes("Someone Else"),
            ),
        ).toBeFalse();
        expect(r.songs.length).toBe(3);
    }
    expect(
        rankResults("radiohead", mixed).artists.some((a) =>
            a.name.includes("Tribute"),
        ),
    ).toBeTrue();
});
test("an unrelated artist sharing a song title cannot take over a query", () => {
    const r = rankResults(
        "karma police",
        { ...mixed, artists: [band("Karma Police")] },
        new Map(),
        tracks,
    );
    expect(r.topResults[0]).toEqual({
        kind: "song",
        id: "Karma PoliceRadiohead",
    });
    expect(r.artists[0]?.name).toBe("Karma Police");
});
test("credit and title search works in either order and tolerates edits", () => {
    for (const q of [
        "radiohead karma police",
        "karma police radiohead",
        "radihead karma police",
        "karma polcie",
        "radiohead kar",
        "karma police ok computer",
    ]) {
        expect(rankResults(q, mixed, new Map(), tracks).topResults[0]?.id).toBe(
            "Karma PoliceRadiohead",
        );
    }
    const r = rankResults("OK Computer", mixed, new Map(), tracks);
    expect(r.topResults[0]?.id).toBe("OK ComputerRadiohead");
    expect(r.topResults.some((x) => x.id.includes("8-bit"))).toBeFalse();
});

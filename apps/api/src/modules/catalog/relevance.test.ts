import { test, expect } from "bun:test";
import { rankResults, textRelevance, type Signals } from "./relevance";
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
test("An exact artist puts studio albums before unrelated same-title releases", () => {
    const result = rankResults("Metallica", {
        artists: [band("Metallica"), band("Metallica Tribute")],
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

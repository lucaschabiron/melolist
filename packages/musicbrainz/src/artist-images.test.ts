import { test, expect, afterEach } from "bun:test";
import { artistConnections, artistProfile, photoScore } from "./artist-images";
import type { MbArtist } from "./types";

const original = globalThis.fetch;
afterEach(() => {
    globalThis.fetch = original;
});
const mb: MbArtist = {
    id: "test",
    name: "Test Group",
    type: "Group",
    relations: [
        {
            type: "wikidata",
            url: { resource: "https://www.wikidata.org/wiki/Q123" },
        },
    ],
    genres: [
        { name: "jazz", count: 2 },
        { name: "pop", count: 0 },
        { name: "fusion", count: 5 },
    ],
};
test("prefer group framing for bands and reject artwork and small images", () => {
    for (const file of [
        "Group_logo.png",
        "Band composite.jpg",
        "Poster.jpg",
        "Artist.svg",
    ])
        expect(photoScore(file, 1600, 900, true)).toBe(-Infinity);
    expect(photoScore("Artist.jpg", 310, 220, false)).toBe(-Infinity);
    expect(photoScore("Show.jpg", 1500, 960, true)).toBeGreaterThan(
        photoScore("Headshot.jpg", 960, 1500, true),
    );
    expect(photoScore("Show.jpg", 1500, 960, false)).toBeLessThan(
        photoScore("Headshot.jpg", 960, 1200, false),
    );
});
test("membership roles collapse to one link, giving current roles priority", () => {
    const member = { id: "f181961b-20f7-459e-89de-920ef03c7ed0", name: "Alex" };
    expect(
        artistConnections({
            ...mb,
            relations: [
                { type: "member of band", artist: member, ended: true },
                { type: "member of band", artist: member },
                { type: "producer", artist: member },
            ],
        }),
    ).toEqual([{ name: "Alex", mbid: member.id, former: false }]);
});
test("choose among linked photos with attribution, ignoring deprecated claims", async () => {
    globalThis.fetch = (async (input: URL) => {
        if (input.hostname === "www.wikidata.org")
            return Response.json({
                entities: {
                    Q123: {
                        claims: {
                            P18: ["Old.jpg", "Solo.jpg"].map((value, i) => ({
                                rank: i ? "normal" : "deprecated",
                                mainsnak: { datavalue: { value } },
                            })),
                        },
                        sitelinks: { enwiki: { title: "Example" } },
                    },
                },
            });
        if (input.hostname === "en.wikipedia.org")
            return Response.json({
                query: {
                    pages: {
                        1: {
                            title: "Example",
                            extract: "First paragraph.\nSecond paragraph.",
                            pageimage: "Group.jpg",
                            pageprops: { wikibase_item: "Q123" },
                        },
                    },
                },
            });
        expect(input.searchParams.get("titles")).toBe(
            "File:Solo.jpg|File:Group.jpg",
        );
        return Response.json({
            query: {
                pages: {
                    1: {
                        title: "File:Solo.jpg",
                        imageinfo: [
                            { mime: "image/jpeg", width: 800, height: 1400 },
                        ],
                    },
                    2: {
                        title: "File:Group.jpg",
                        imageinfo: [
                            {
                                mime: "image/jpeg",
                                width: 1600,
                                height: 950,
                                thumburl: "https://unrelated.example/path",
                                extmetadata: {
                                    Artist: { value: "<a>Sam</a>" },
                                    LicenseShortName: { value: "CC BY 4.0" },
                                },
                            },
                        ],
                    },
                },
            },
        });
    }) as unknown as typeof fetch;
    const result = await artistProfile(mb);
    expect(result.imageUrl).toContain(
        "https://commons.wikimedia.org/wiki/Special:FilePath/Group.jpg",
    );
    expect(result.profile.photo?.author).toBe("Sam");
    expect(result.bio).toBe("First paragraph.");
    expect(result.profile.genres).toEqual(["fusion", "jazz"]);
});
test("optional provider failure leaves MusicBrainz metadata usable", async () => {
    globalThis.fetch = (async () => {
        throw new Error("offline");
    }) as unknown as typeof fetch;
    const result = await artistProfile(mb);
    expect(result.profile.type).toBe("Group");
    expect(result.imageUrl).toBeNull();
    expect(result.profile.article).toBeNull();
});

test("the snapshot fallback refuses mismatched external identifiers", async () => {
    const artist = {
        id: "00000000-0000-4000-8000-000000000001",
        name: "Example",
    };
    globalThis.fetch = (async (input: URL) => {
        if (input.searchParams.get("action") === "query") {
            expect(input.searchParams.get("srsearch")).toBe(
                "haswbstatement:P434=" + artist.id,
            );
            return Response.json({ query: { search: [{ title: "Q42" }] } });
        }
        return Response.json({
            entities: {
                Q42: {
                    claims: {
                        P434: [
                            {
                                mainsnak: {
                                    datavalue: { value: "another id" },
                                },
                            },
                        ],
                    },
                },
            },
        });
    }) as unknown as typeof fetch;
    await expect(artistProfile(artist, true)).rejects.toThrow(
        "Unverified Wikidata artist",
    );
});

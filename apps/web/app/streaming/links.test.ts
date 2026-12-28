import { expect, test } from "bun:test";
import {
    applePlayer,
    destination,
    isProvider,
    listenPath,
    names,
    type Provider,
} from "./links";

test("Provider URLs address the correct entity kind", () => {
    expect(destination("apple", "track", "", "1663913997").href).toBe(
        "https://music.apple.com/song/1663913997",
    );
    expect(
        destination("spotify", "artist", "", "3NH8t45zOTqzlZgBvZRjvB").href,
    ).toBe("https://open.spotify.com/artist/3NH8t45zOTqzlZgBvZRjvB");
    expect(destination("tidal", "album", "", "1765476").href).toBe(
        "https://tidal.com/browse/album/1765476",
    );
    expect(destination("deezer", "track", "", "123").href).toBe(
        "https://www.deezer.com/track/123",
    );
    const playlist = "OLAK5uy_kRFtfe2Xei1gT3PqnLAwXL_7irsjbifMU";
    expect(destination("youtube", "album", "", playlist).href).toBe(
        "https://music.youtube.com/playlist?list=" + playlist,
    );
    expect(destination("youtube", "track", "", playlist).direct).toBe(false);
    expect(
        destination("youtube", "artist", "", "UCtBjt766LG9EDVKZx4Q4IHw").direct,
    ).toBe(true);
    expect(destination("youtube", "track", "", "abcde-fghij").direct).toBe(
        true,
    );
});
test("Missing or untrusted IDs always give an encoded service search", () => {
    const query = "Beyoncé & A/B ?#";
    for (const provider of Object.keys(names) as Provider[]) {
        const search = destination(provider, "track", query);
        expect(search.direct).toBe(false);
        expect(search.href.endsWith(encodeURIComponent(query))).toBe(true);
        for (const id of [
            "//example.com",
            "javascript:alert(1)",
            "1?redirect=//example.com",
            "12/34",
        ]) {
            expect(destination(provider, "track", query, id)).toEqual(search);
        }
    }
});

test("Only an explicit streaming service enables one-click listening", () => {
    for (const key of Object.keys(names)) expect(isProvider(key)).toBe(true);
    for (const invalid of [
        "ask",
        undefined,
        null,
        "",
        "constructor",
        "__proto__",
        "https://example.com",
        ["apple"],
    ])
        expect(isProvider(invalid)).toBe(false);
});

test("Catalog text cannot change the destination or inject redirect parameters", () => {
    const query = "A & B #song?provider=tidal&id=other";
    const url = new URL(
        listenPath("apple", "track", "recording", query),
        "https://melolist.com",
    );
    expect(url.pathname).toBe("/api/listen");
    expect(url.searchParams.getAll("provider")).toEqual(["apple"]);
    expect(url.searchParams.getAll("id")).toEqual(["recording"]);
    expect(url.searchParams.get("q")).toBe(query);
});

test("Apple previews only embed direct, numeric catalogue matches", () => {
    expect(applePlayer("album", "123", "fr-FR")).toBe(
        "https://embed.music.apple.com/fr/album/123",
    );
    expect(applePlayer("track", "456", "en-GB")).toBe(
        "https://embed.music.apple.com/gb/song/456",
    );
    expect(applePlayer("track", "456", "fr")).toBe(
        "https://embed.music.apple.com/us/song/456",
    );
    for (const id of [
        undefined,
        "",
        "0",
        "0123",
        "123?i=2",
        "1/2",
        "https://example.test",
        "1".repeat(19),
    ]) {
        expect(applePlayer("album", id, "en-US")).toBeNull();
    }
});

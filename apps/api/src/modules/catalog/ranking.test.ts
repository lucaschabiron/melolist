import { expect, test } from "bun:test";
import {
    edits,
    escapePattern,
    ranked,
    scoreMatch,
    swaps,
    type Candidate,
} from "./ranking";

const artist = (k: string, weight: number, mbid = k): Candidate => ({
    mbid,
    k,
    weight,
    label: k,
    source: "artist",
});

test("swapped letters, substitutions and omissions count as single edits", () => {
    for (const word of ["radiohaed", "radiohed", "radiphead", "radiohhead"]) {
        expect(edits(word, "radiohead", 2)).toBe(1);
        expect(scoreMatch(artist("radiohead", 1154), word)).toBeGreaterThan(0);
    }
    expect(swaps("bjrok")).toContain("bjork");
    expect(edits("bjrok", "bjork", 1)).toBe(1);
    expect(scoreMatch(artist("radiohead", 1154), "road")).toBe(0);
    expect(scoreMatch(artist("car", 5), "cat")).toBe(0);
});
test("prefer exact names, then popular prefixes, and deduplicate aliases", () => {
    const names = [
        artist("radiohead", 1154),
        artist("radio", 1),
        artist("radioband", 2),
        { ...artist("radioh", 1154, "radiohead"), source: "alias" as const },
    ];
    expect(ranked(names, "radio").map((x) => x.mbid)).toEqual([
        "radio",
        "radiohead",
        "radioband",
    ]);
    expect(ranked(names, "radioh")[0]?.source).toBe("alias");
    expect(ranked(names, "ra")[0]?.mbid).toBe("radiohead");
});
test("ignore a leading article only for actual words", () => {
    const band = { ...artist("thebeatles", 3000), label: "The Beatles" };
    expect(scoreMatch(band, "beatles")).toBeGreaterThan(90);
    expect(scoreMatch(artist("theory", 20), "ory")).toBe(0);
});
test("keep literal SQL patterns literal", () => {
    expect(escapePattern("100%_\\")).toBe("100\\%\\_\\\\");
});

test("find inner title words without promoting them over the full title", () => {
    const title = { ...artist("afterthetide", 4), source: "album" as const };
    const exact = { ...artist("tide", 1), source: "album" as const };
    expect(ranked([title, exact], "tide").map((r) => r.k)).toEqual([
        "tide",
        "afterthetide",
    ]);
    expect(scoreMatch(title, "tid")).toBe(0);
});

test("swaps respect Unicode characters, repeated letters and length limits", () => {
    expect(swaps("radiohaed")).toContain("radiohead");
    expect(swaps("aaaa")).toEqual([]);
    expect(swaps("a🎵bc")).toContain("🎵abc");
    expect(swaps("0123456789abcdef")).toEqual([]);
    expect(edits("カナダ", "カダナ", 1)).toBe(1);
});

test("the canonical result wins ties with aliases for the same artist", () => {
    const band = { ...artist("acdc", 600), label: "AC/DC" };
    const alias = { ...band, label: "AC DC", source: "alias" as const };
    expect(ranked([alias, band], "acdc").map((r) => r.label)).toEqual([
        "AC/DC",
    ]);
});

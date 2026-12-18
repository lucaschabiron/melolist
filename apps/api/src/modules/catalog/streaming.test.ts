import { expect, test } from "bun:test";
import { appleAlbum, fromRecording, fromWikidata } from "./streaming";

test("Only a unique artist, title and year match can supply the Apple album", () => {
    const target = {
        kind: "album" as const,
        mbid: "group",
        artist: "PNL",
        title: "Deux frères",
        year: "2019",
    };
    const album = {
        collectionName: "Deux fre\u0300res",
        artistName: "pnl",
        releaseDate: "2019-04-03",
        collectionId: 1663913990,
    };
    expect(appleAlbum(target, [album, album])).toBe("1663913990");
    expect(
        appleAlbum(target, [
            { ...album, artistName: "Other" },
            { ...album, releaseDate: "2020" },
            { ...album, collectionName: "Deux frères (Deluxe)" },
        ]),
    ).toBeUndefined();
    expect(
        appleAlbum(target, [album, { ...album, collectionId: 42 }]),
    ).toBeUndefined();
    expect(appleAlbum({ ...target, year: undefined }, [album])).toBeUndefined();
});

test("Recording lookups reject ambiguous IDs and misleading credits", () => {
    const target = {
        kind: "track" as const,
        mbid: "recording",
        artist: "PNL",
        title: "Au DD",
    };
    const row = {
        recording_mbid: target.mbid,
        artist_name: target.artist,
        track_name: target.title,
        apple_music_track_ids: ["1663913997"],
        spotify_track_ids: ["one", "two"],
    };
    expect(fromRecording(target, [row], "apple")).toBe("1663913997");
    expect(fromRecording(target, [row], "spotify")).toBeUndefined();
    for (const change of [
        { artist_name: "cover band" },
        { track_name: "Au DD - Live" },
        { recording_mbid: "other" },
    ]) {
        expect(
            fromRecording(target, [{ ...row, ...change }], "apple"),
        ).toBeUndefined();
    }
});

test("Wikidata IDs must belong to one item and the correct entity type", () => {
    const row = {
        item: { value: "Q1" },
        p: { value: "http://www.wikidata.org/prop/direct/P2205" },
        id: { value: "album-id" },
    };
    expect(fromWikidata("album", [row])).toEqual({ spotify: "album-id" });
    expect(fromWikidata("artist", [row])).toEqual({});
    expect(fromWikidata("track", [row])).toEqual({});
    expect(
        fromWikidata("album", [row, { ...row, item: { value: "Q2" } }]),
    ).toEqual({});
});

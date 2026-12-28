import { expect, test } from "bun:test";
import {
    appleAlbum,
    appleTrack,
    fromRecording,
    fromWikidata,
    mergeLinks,
} from "./streaming";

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
    expect(appleAlbum(target, [{ ...album, collectionId: 0 }])).toBeUndefined();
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

test("Apple track fallback checks original collection, duration, year and unique ID", () => {
    const item = {
        kind: "track" as const,
        mbid: "track",
        title: "Au DD",
        artist: "PNL",
        year: "2019",
        album: "Deux frères",
        ms: 240000,
    };
    const song = {
        trackName: item.title,
        artistName: item.artist,
        collectionName: item.album,
        trackTimeMillis: 240800,
        releaseDate: "2019-04-04",
        trackId: 123,
    };
    expect(appleTrack(item, [song, song])).toBe("123");
    expect(appleTrack(item, [song, { ...song, trackId: 124 }])).toBeUndefined();
    for (const delta of [
        { trackTimeMillis: 250000 },
        { releaseDate: "2022" },
        { trackName: "Au DD - Live" },
        { collectionName: "Best of" },
        { artistName: "Cover" },
    ])
        expect(appleTrack(item, [{ ...song, ...delta }])).toBeUndefined();
    const row = {
        recording_mbid: item.mbid,
        artist_name: item.artist,
        track_name: item.title,
        apple_music_track_ids: ["123"],
    };
    expect(
        fromRecording(
            item,
            [row, { ...row, apple_music_track_ids: ["124"] }],
            "apple",
        ),
    ).toBeUndefined();
});

test("conflicting Apple song IDs fall back to search without losing other providers", () => {
    const matched = { apple: "123", spotify: "example" };
    expect(mergeLinks("track", matched, { apple: "456" })).toEqual({
        spotify: "example",
    });
    expect(mergeLinks("track", matched, { apple: "123" })).toEqual(matched);
    expect(mergeLinks("track", {}, { apple: "123" })).toEqual({ apple: "123" });
    expect(mergeLinks("track", matched, {})).toEqual(matched);
    // Only the verified catalogue response can supply an album ID.
    expect(mergeLinks("album", matched, { apple: "456" })).toEqual(matched);
    expect(mergeLinks("album", {}, { apple: "123" })).toEqual({});
    expect(mergeLinks("artist", {}, { apple: "123" })).toEqual({
        apple: "123",
    });
});

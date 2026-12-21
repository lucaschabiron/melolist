import { parseRating } from "../../../lib/ratings";
import { expect, test } from "bun:test";
import { metrics, editionDetails, type Medium } from "./album-data";

function disc(position: number, lengthMs: number | null): Medium {
    return {
        id: String(position),
        position,
        format: "CD",
        title: null,
        tracks: [
            {
                id: String(position),
                recordingMbid: null,
                number: "1",
                position: 1,
                title: "Opening",
                lengthMs,
            },
        ],
    };
}
test("album runtime counts all discs and omits uncertain totals", () => {
    expect(metrics([disc(1, 1800000), disc(2, 1860000)])).toEqual({
        count: 2,
        runtime: "1 hr 1 min",
    });
    expect(metrics([disc(1, 1800000), disc(2, null)])).toEqual({
        count: 2,
        runtime: null,
    });
    expect(metrics([])).toEqual({ count: 0, runtime: null });
});
test("rating input keeps zero distinct from empty and accepts tenths", () => {
    expect(parseRating("0")).toBe(0);
    expect(parseRating("8.5")).toBe(8.5);
    expect(parseRating("8,5")).toBe(8.5);
    expect(parseRating("10")).toBe(10);
    expect(parseRating(" 8,7 ")).toBe(8.7);
    expect(parseRating("10.0")).toBe(10);
    for (const input of ["", "8.75", "-1", "10.1", "11", "9/10"])
        expect(parseRating(input)).toBeNull();
});
test("edition label shows format, region and year", () => {
    expect(
        editionDetails({
            musicbrainzId: "id",
            title: "Record",
            formats: ["CD", "DVD"],
            country: "XW",
            releaseDate: "2002-01-01",
            status: "official",
            trackCount: 12,
        }),
    ).toBe("CD + DVD · Worldwide · 2002");
});

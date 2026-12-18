import { test, expect } from "bun:test";
import { directoryPath, parseDirectory, pageNumbers } from "./directory";
import { analyticsPath } from "../app/lib/umami";

test("Public catalogue paths use bounded page numbers and exclude user content", () => {
    expect(directoryPath("artist")).toBe("/discover/artists");
    expect(directoryPath("track", 2)).toBe("/discover/tracks/2");
    expect(parseDirectory(["albums", "16"])).toEqual({
        kind: "album",
        page: 16,
    });
    for (const input of [
        "listeners",
        "artists/01",
        "albums/0",
        "albums/foo",
        "tracks/2/3",
        "tracks/100001",
    ])
        expect(parseDirectory(input.split("/"))).toBeUndefined();
    expect(analyticsPath("/discover/artists/2?q=who")).toBe(
        "/discover/artists/2",
    );
    expect(analyticsPath("/discover/private")).toBe("/discover");
});
test("Pagination stays in range at both ends", () => {
    expect(pageNumbers(1, 2)).toEqual([1, 2]);
    expect(pageNumbers(9, 18)).toEqual([7, 8, 9, 10, 11]);
    expect(pageNumbers(18, 18)).toEqual([14, 15, 16, 17, 18]);
});

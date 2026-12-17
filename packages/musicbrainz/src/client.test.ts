import { expect, test } from "bun:test";
import { releasePages } from "./client";

const first = {
    "release-count": 2,
    "release-offset": 0,
    releases: [{ id: "a", title: "A" }],
};
test("release offset follows the number returned when MusicBrainz caps a page", async () => {
    const pages = releasePages("group", async (path) =>
        path.includes("offset=0")
            ? first
            : {
                  "release-count": 2,
                  "release-offset": 1,
                  releases: [{ id: "b", title: "B" }],
              },
    );
    expect((await pages.next()).value).toEqual(first.releases);
    expect((await pages.next()).value).toEqual([{ id: "b", title: "B" }]);
    expect((await pages.next()).done).toBe(true);
});
test("delivers usable editions before a later request fails", async () => {
    const pages = releasePages("group", async (path) => {
        if (path.includes("offset=0")) return first;
        throw new Error("503");
    });
    expect((await pages.next()).value).toEqual(first.releases);
    await expect(pages.next()).rejects.toThrow("503");
});
test("rejects repeated and incomplete pages", async () => {
    const repeat = releasePages("group", async () => first);
    await repeat.next();
    await expect(repeat.next()).rejects.toThrow("offset");
    const empty = releasePages("group", async () => ({
        ...first,
        releases: [],
    }));
    await expect(empty.next()).rejects.toThrow("Incomplete");
});

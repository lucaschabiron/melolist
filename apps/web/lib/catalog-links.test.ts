import { test, expect } from "bun:test";
import { memberPath } from "./catalog-links";
test("Member links enter interactive pages but preserve searches and review links", () => {
    const id = "b1392450-e666-3926-a536-22c65f834433";
    expect(memberPath("/album/ok-computer~" + id)).toBe("/albums/" + id);
    expect(memberPath("/artist/radiohead~" + id)).toBe("/artists/" + id);
    expect(memberPath("/track/exit-music~" + id)).toBe("/tracks/" + id);
    expect(memberPath("/track/exit-music~" + id + "?track=" + id)).toBe(
        "/tracks/" + id + "?track=" + id,
    );
    expect(memberPath("/listener/me")).toBe("/profile/me");
    for (const path of [
        "/discover?q=music",
        "/artist/band~" + id + "?releases=2",
        "/review/abc~" + id,
    ])
        expect(memberPath(path)).toBe(path);
});

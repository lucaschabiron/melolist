import { expect, test } from "bun:test";
import { analyticsPath, collector, sourceDomain } from "./umami";

const id = "872f1cee-428f-4e8d-a410-2fc5c084af32";
test("Umami needs both a public HTTPS base and a website ID", () => {
    const base = "https://stats.example.com";
    expect(collector(base + "/stats/", id)).toEqual({
        endpoint: base + "/stats/api/send",
        website: id,
    });
    expect(collector(base)).toBeUndefined();
    expect(collector(base, "not-an-id")).toBeUndefined();
    for (const url of [
        undefined,
        "",
        "broken",
        "http://example.com",
        base + "?token=abc",
        "https://user:pw@example.com",
    ]) {
        expect(collector(url, id)).toBeUndefined();
    }
});

test("Page views redact music titles, identifiers, personal routes and searches", () => {
    expect(analyticsPath("/artist/celeste~" + id)).toBe("/artist");
    expect(analyticsPath("/albums/" + id + "?edition=test")).toBe("/album");
    expect(analyticsPath("/album/in-rainbows~" + id)).toBe("/album");
    expect(analyticsPath("/track/nights~" + id)).toBe("/track");
    expect(analyticsPath("/track/private")).toBe("/track");
    expect(analyticsPath("/discover?q=private#secret")).toBe("/discover");
    expect(analyticsPath("/welcome")).toBe("/");
    for (const path of ["/listener/alice", "/profile/alice"])
        expect(analyticsPath(path)).toBe("/profile");
    expect(analyticsPath("/review/private~" + id)).toBe("/community");
    for (const path of [
        "/login",
        "/signup",
        "/forgot-password",
        "/reset-password?token=secret",
        "/connect/mcp",
        "/settings",
        "/admin",
        "/list/private~" + id,
        "/unknown",
    ]) {
        expect(analyticsPath(path)).toBeUndefined();
    }
});

test("Traffic sources keep only the external origin", () => {
    expect(
        sourceDomain("https://example.com/private?q=abc#frag", "melolist.com"),
    ).toBe("https://example.com");
    for (const ref of [
        "",
        "invalid",
        "https://melolist.com/settings",
        "file:///private",
    ]) {
        expect(sourceDomain(ref, "melolist.com")).toBeUndefined();
    }
});

import { expect, test } from "bun:test";
import { discoverHref } from "./catalog-links";

test("Top keeps its unfiltered Discover URL", () => {
    expect(discoverHref("Silver Rain", "all")).toBe("/discover?q=Silver%20Rain");
});

test("query text cannot override the selected Discover filter", () => {
    const query = "A+B &type=artists #3";
    const url = new URL(discoverHref(query, "albums"), "https://example.invalid");
    expect([...url.searchParams]).toEqual([
        ["q", query],
        ["type", "albums"],
    ]);
    expect(url.hash).toBe("");
});

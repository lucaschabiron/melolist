import { test, expect } from "bun:test";
import { responsiveArt, archiveFallback, archivePreview } from "./artwork";
const id = "b1392450-e666-3926-a536-22c65f834433";
const base = "https://images.melolist.com/covers/" + id;
const master = base + "-0123456789abcdef-full.webp";
const caa = "https://coverartarchive.org/release-group/" + id + "/front";
test("Responsive art only uses complete R2 sets, with a fallback for both generations", () => {
    expect(responsiveArt(master, "58px")).toEqual({
        sizes: "58px",
        srcSet:
            master.replace("-full", "-160") +
            " 160w, " +
            master.replace("-full", "-320") +
            " 320w, " +
            master +
            " 500w",
    });
    expect(
        responsiveArt(master.replace("covers", "artists"), "44px").srcSet,
    ).toContain("1280w");
    for (const src of [base + ".webp", caa, caa + "-500"])
        expect(responsiveArt(src, "50px")).toEqual({});
    for (const src of [base + ".webp", master])
        expect(archiveFallback(src)).toBe(caa + "-500");
    expect(archivePreview(caa)).toBe(caa + "-500");
    expect(archivePreview(master)).toBe(master);
});
test("Archive thumbnails have a second size if the preferred derivative is missing", () => {
    expect(archiveFallback(caa + "-500")).toBe(caa + "-250");
    expect(archiveFallback(caa)).toBe(caa + "-250");
});

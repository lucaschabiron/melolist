import { expect, test } from "bun:test";
import { skippedRows, skipCounts, type PreviewRow } from "./decisions";

function row(id: string): PreviewRow {
    return {
        album: { artist: "Test", title: id, rating: 0, heard: true },
        match: {
            id,
            artist: "Test",
            title: id,
            rating: null,
            heard: false,
            wanted: false,
            archived: false,
            year: null,
        },
        ambiguous: false,
        revision: 0,
    };
}
test("one reason per omitted row, including manual exclusions and zero ratings", () => {
    const stored = row("stored");
    const rows: PreviewRow[] = [
        { ...stored, match: { ...stored.match!, rating: 0, heard: true } },
        { ...stored, match: { ...stored.match!, archived: true } },
        row("a"),
        row("a"),
        { ...stored, match: null, ambiguous: true },
        { ...stored, match: null },
        { ...stored, match: null, choice: "skipped" },
        row("excluded"),
        { ...row("r"), match: { ...row("r").match!, rating: 85 } },
    ];
    expect(skippedRows(rows, [2]).map((r) => r.reason)).toEqual([
        "saved",
        "archived",
        "duplicate",
        "ambiguous",
        "missing",
        "app",
        "excluded",
        "replacement",
    ]);
    expect(skipCounts(["constructor"])).toBeNull();
    expect(skipCounts(["__proto__"])).toBeNull();
});
test("198 plus two omissions reconciles a full batch", () => {
    const rows = Array.from({ length: 200 }, (_, i) => row(String(i)));
    rows[199]!.match = null;
    const picked = Array.from({ length: 198 }, (_, i) => i);
    const omitted = skippedRows(rows, picked);
    expect(skipCounts(omitted.map((r) => r.reason))).toEqual({
        excluded: 1,
        missing: 1,
    });
    expect(picked.length + omitted.length).toBe(rows.length);
});

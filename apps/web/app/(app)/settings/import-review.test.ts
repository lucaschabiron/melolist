import { expect, test } from "bun:test";
import type { PreviewRow } from "@melolist/api/imports";
import { reviewRows, selectedAlbums } from "./import-review";

function row(
    id: string,
    score: number | null,
    stored: number | null = null,
): PreviewRow {
    return {
        album: {
            title: id,
            artist: "Example",
            rating: score,
            heard: score !== null,
        },
        match: {
            id,
            title: id,
            artist: "Example",
            rating: stored,
            year: null,
            heard: stored !== null,
            wanted: false,
            archived: false,
        },
        ambiguous: false,
        revision: 1,
    };
}

test("review separates missing and conflicting matches from three safe selections, including a zero", () => {
    const draft = [
        row("a", 0),
        row("b", 82),
        row("c", null),
        { ...row("d", 90), match: null },
        row("e", 91, 0),
        row("f", 45, 45),
    ];
    const { initial, issues } = reviewRows(draft);
    expect(initial).toEqual([0, 1, 2]);
    expect([...issues]).toEqual([3, 4]);
    const picks = selectedAlbums(draft, [...initial, 4]);
    expect(picks.filter((p) => p.replace)).toEqual([
        { id: "e", index: 4, previous: 0, replace: true },
    ]);
});

test("duplicate results never select themselves and archived albums stay excluded", () => {
    const archived = row("c", 60);
    archived.match!.archived = true;
    const review = reviewRows([row("a", 0), row("a", 95), archived]);
    expect([...review.issues]).toEqual([0, 1]);
    expect(review.initial).toEqual([]);
});

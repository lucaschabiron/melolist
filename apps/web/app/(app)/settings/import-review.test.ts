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

test("reloading a review keeps exclusions even when the draft revision changes", () => {
    const draft = [row("a", 80), row("b", 70), row("c", 0)];
    const { initial } = reviewRows(draft);
    expect(initial).toEqual([0, 1, 2]);
    const picks = selectedAlbums(
        draft,
        initial.filter((i) => i !== 1),
    );
    expect(picks.map((pick) => pick.id)).toEqual(["a", "c"]);

    const fresh = draft.map((item) => ({ ...item, revision: 2 }));
    const retry = reviewRows(fresh, { rows: draft, picks });
    expect(selectedAlbums(fresh, retry.initial)).toEqual(picks);
    expect(reviewRows(fresh, { rows: draft, picks: [] }).initial).toEqual([]);
    expect(reviewRows(fresh).initial).toEqual([0, 1, 2]);
});

test("only changed ratings need fresh approval, including zero and cleared ratings", () => {
    const draft = [row("a", 80, 60), row("b", 70, 50), row("c", 30, 0)];
    const picks = selectedAlbums(draft, [0, 1, 2]);
    const fresh = [row("a", 80, 0), row("b", 70), row("c", 30, 0)];
    const { initial } = reviewRows(fresh, { rows: draft, picks });
    expect(initial).toEqual([2]);
    expect(selectedAlbums(fresh, [...initial, 0])).toEqual([
        { index: 2, id: "c", previous: 0, replace: true },
        { index: 0, id: "a", previous: 0, replace: true },
    ]);
});

test("a pick stays on its source row and cannot transfer to another match", () => {
    const draft = [row("a", 80), row("b", 70), row("b", 60)];
    const picks = selectedAlbums(draft, [0, 2]);
    const fresh = [
        { ...draft[0]!, match: row("d", 80).match },
        { ...draft[1]!, match: row("a", 70).match },
        draft[2]!,
    ];
    expect(reviewRows(draft, { rows: draft, picks }).initial).toEqual([0, 2]);
    expect(reviewRows(fresh, { rows: draft, picks }).initial).toEqual([2]);
});

test("a second retry keeps the newly approved match and the original exclusion", () => {
    const draft = [row("a", 80), row("b", 70), row("c", 60)];
    const first = selectedAlbums(draft, [0, 2]);
    const fresh = draft.map((item, index) => ({
        ...item,
        revision: 2,
        match: index === 2 ? row("d", 60).match : item.match,
    }));
    const retry = reviewRows(fresh, { rows: draft, picks: first });
    expect(retry.initial).toEqual([0]);
    const approved = selectedAlbums(fresh, [...retry.initial, 2]);
    const next = reviewRows(fresh, { rows: fresh, picks: approved });
    expect(selectedAlbums(fresh, next.initial)).toEqual([
        { index: 0, id: "a", previous: null, replace: false },
        { index: 2, id: "d", previous: null, replace: false },
    ]);
});

test("reloading cannot retain a missing, archived or already saved match", () => {
    const draft = [row("a", 80), row("b", 70), row("c", null)];
    const picks = selectedAlbums(draft, [0, 1, 2]);
    const archived = row("b", 70);
    archived.match!.archived = true;
    const saved = row("c", null);
    saved.match!.wanted = true;
    const fresh = [{ ...draft[0]!, match: null }, archived, saved];
    expect(reviewRows(fresh, { rows: draft, picks }).initial).toEqual([]);
});

test("a new duplicate requires a choice even if the original match did not change", () => {
    const draft = [row("a", 80), row("b", 30), row("c", 70)];
    const fresh = [
        draft[0]!,
        { ...draft[1]!, match: draft[0]!.match },
        draft[2]!,
    ];
    const picks = selectedAlbums(draft, reviewRows(draft).initial);
    expect(reviewRows(fresh, { rows: draft, picks }).initial).toEqual([2]);
});

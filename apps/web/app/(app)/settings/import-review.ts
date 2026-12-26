import {
    decision,
    type PreviewRow,
    type Selection,
} from "@melolist/api/imports";

export type PreviousReview = { rows: PreviewRow[]; picks: Selection[] };

export function reviewRows(rows: PreviewRow[], previous?: PreviousReview) {
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    const newMatches = new Set<string>();
    for (const [index, { match }] of rows.entries()) {
        if (!match) continue;
        // A newly competing row invalidates any earlier choice for this album.
        if (previous && previous.rows[index]?.match?.id !== match.id)
            newMatches.add(match.id);
        if (seen.has(match.id)) duplicates.add(match.id);
        seen.add(match.id);
    }
    // A draft's source rows keep their indices across match revisions.
    const picks = previous && new Map(previous.picks.map((p) => [p.index, p]));
    const issues = new Set<number>();
    const initial: number[] = [];
    rows.forEach(({ album, match }, index) => {
        if (!match) {
            issues.add(index);
            return;
        }
        const action = decision(album, match);
        if (duplicates.has(match.id) || action === "Replace rating")
            issues.add(index);
        if (action === "Archived" || action === "Already saved") return;
        if (picks) {
            const pick = picks.get(index);
            if (
                pick?.id === match.id &&
                pick.previous === match.rating &&
                !newMatches.has(match.id)
            )
                initial.push(index);
        } else if (!issues.has(index)) initial.push(index);
    });
    return { issues, initial, duplicates };
}

export function selectedAlbums(
    rows: PreviewRow[],
    selected: number[],
): Selection[] {
    return selected.map((index) => {
        const row = rows[index];
        if (!row?.match)
            throw new Error("Select a matched album before importing.");
        const { album, match } = row;
        return {
            index,
            id: match.id,
            previous: match.rating,
            replace: decision(album, match) === "Replace rating",
        };
    });
}

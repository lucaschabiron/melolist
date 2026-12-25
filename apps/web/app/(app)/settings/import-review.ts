import {
    decision,
    type PreviewRow,
    type Selection,
} from "@melolist/api/imports";

export function reviewRows(rows: PreviewRow[], previous?: Selection[]) {
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    for (const { match } of rows) {
        if (!match) continue;
        if (seen.has(match.id)) duplicates.add(match.id);
        seen.add(match.id);
    }
    // A draft's source rows keep their indices across match revisions.
    const picks = previous && new Map(previous.map((p) => [p.index, p]));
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
            if (pick?.id === match.id && pick.previous === match.rating)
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

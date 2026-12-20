import {
    decision,
    type PreviewRow,
    type Selection,
} from "@melolist/api/imports";

export function reviewRows(rows: PreviewRow[]) {
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    for (const { match } of rows) {
        if (!match) continue;
        if (seen.has(match.id)) duplicates.add(match.id);
        seen.add(match.id);
    }
    const issues = new Set<number>();
    const initial: number[] = [];
    rows.forEach(({ album, match }, index) => {
        if (!match || duplicates.has(match.id)) {
            issues.add(index);
            return;
        }
        switch (decision(album, match)) {
            case "Replace rating":
                issues.add(index);
                break;
            case "Add rating":
            case "Mark as listened":
            case "Want to listen":
                initial.push(index);
        }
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

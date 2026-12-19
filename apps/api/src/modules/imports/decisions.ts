import type { ImportedAlbum } from "@melolist/db";
export type Match = {
    id: string;
    artist: string;
    title: string;
    year: number | null;
    rating: number | null;
    heard: boolean;
    wanted: boolean;
    archived: boolean;
};
export type PreviewRow = {
    album: ImportedAlbum;
    match: Match | null;
    ambiguous: boolean;
    revision: number;
    choice?: "skipped" | "suggested";
};
export function decision(album: ImportedAlbum, match: Match) {
    if (match.archived) return "Archived";
    if (
        album.rating !== null &&
        match.rating !== null &&
        album.rating !== match.rating
    )
        return "Replace rating";
    if (album.heard && !match.heard) return "Mark as listened";
    if (album.rating !== null && match.rating === null) return "Add rating";
    if (!album.heard && !match.heard && !match.wanted) return "Want to listen";
    return "Already saved";
}
export type Selection = {
    index: number;
    id: string;
    previous: number | null;
    replace: boolean;
};

export const skipLabels = {
    saved: "Already saved",
    archived: "Archived",
    duplicate: "Duplicate",
    ambiguous: "Multiple matches",
    missing: "No match",
    app: "Skipped by app",
    replacement: "Rating kept",
    excluded: "Not selected",
};
type SkipReason = keyof typeof skipLabels;

export function skippedRows(rows: PreviewRow[], selected: number[]) {
    const picked = new Set(selected);
    const counts = new Map<string, number>();
    for (const { match } of rows) {
        if (match) counts.set(match.id, (counts.get(match.id) ?? 0) + 1);
    }
    function reason({
        album,
        match,
        choice,
        ambiguous,
    }: PreviewRow): SkipReason {
        if (!match) {
            if (choice === "skipped") return "app";
            return ambiguous ? "ambiguous" : "missing";
        }
        const action = decision(album, match);
        if (action === "Archived") return "archived";
        if (action === "Already saved") return "saved";
        if (counts.get(match.id)! > 1) return "duplicate";
        if (action === "Replace rating") return "replacement";
        return "excluded";
    }
    return rows.flatMap((row, index) =>
        picked.has(index) ? [] : [{ index, reason: reason(row) }],
    );
}

// Snapshot of the client's final review, including manual matches. Never use
// these labels to authorize writes. Only aggregate counts survive confirmation.
export function skipCounts(reasons: string[]) {
    const counts: Record<string, number> = {};
    for (const reason of reasons) {
        if (!Object.prototype.hasOwnProperty.call(skipLabels, reason))
            return null;
        counts[reason] = (counts[reason] ?? 0) + 1;
    }
    return counts;
}

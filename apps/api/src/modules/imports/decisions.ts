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
    if (album.heard && !match.heard) return "Mark listened";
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

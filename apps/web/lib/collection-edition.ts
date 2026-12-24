import type { Edition } from "../app/(app)/albums/[mbid]/album-data";

// The share key can fall back to MusicBrainz. Collection entries require
// the local release ID from this album's active editions.
export function displayedEditionId(
    editions: Pick<Edition, "id">[],
    selected?: string,
) {
    if (!selected) return;
    const matches = editions.filter((edition) => edition.id === selected);
    return matches.length === 1 ? selected : undefined;
}

export function setCopyEdition(
    assigned: Record<string, string[]>,
    format: string,
    index: number,
    id: string,
) {
    const ids = assigned[format]?.slice() ?? [];
    if (id) ids[index] = id;
    else ids.splice(index, 1);
    return { ...assigned, [format]: ids };
}

export type Hit = { id: string; kind: "artist" | "album" | "song" };
export type Song = {
    id: string;
    title: string;
    artist: string;
    album: string;
    albumId?: string;
    image: string | null;
};

type Identity = { id: string } | { id?: string | null; mbid: string };
function identity(row: Identity) {
    return "mbid" in row ? (row.id ?? row.mbid) : row.id;
}

// Resolve the ranked references before grouping. A missing album must never
// hide an otherwise navigable song. Links belong to the calling screen.
export function rankedResults<
    A extends Identity & { name: string; matchedAlias?: string },
    B extends Identity & { title: string },
    P extends { handle: string },
>(
    query: string,
    input: {
        artists: A[];
        albums: B[];
        songs: Song[];
        people: P[];
        topResults?: Hit[];
    },
) {
    const { artists, albums, songs, people, topResults } = input;
    const rows = [
        ...artists.map((item) => ({
            kind: "artist" as const,
            id: identity(item),
            title: item.name,
            item,
        })),
        ...albums.map((item) => ({
            kind: "album" as const,
            id: identity(item),
            title: item.title,
            item,
        })),
        ...songs.map((item) => ({
            kind: "song" as const,
            id: item.id,
            title: item.title,
            item,
        })),
    ];
    const key = (hit: Hit) => hit.kind + ":" + hit.id;
    const index = new Map(rows.map((row) => [key(row), row]));
    const hits = topResults
        ? topResults.flatMap((hit) => index.get(key(hit)) ?? [])
        : rows.slice(0, 8);
    const groups = new Map<string, Song[]>();
    const nested = new Set<string>();
    if (topResults) {
        const ranks = new Map(hits.map((hit, i) => [key(hit), i]));
        for (const song of songs) {
            if (!song.albumId) continue;
            const album = ranks.get("album:" + song.albumId);
            if (
                album === undefined ||
                (ranks.get("song:" + song.id) ?? Infinity) < album
            )
                continue;
            if (!groups.has(song.albumId)) groups.set(song.albumId, []);
            groups.get(song.albumId)!.push(song);
            nested.add(song.id);
        }
    }
    const music = hits.filter(
        (hit) => hit.kind !== "song" || !nested.has(hit.id),
    );
    const term = query.trim().toLowerCase();
    const listeners =
        !music.length || term.startsWith("@")
            ? people.slice(0, 3)
            : music.some(
                    (hit) =>
                        hit.title.toLowerCase() === term ||
                        (hit.kind === "artist" &&
                            hit.item.matchedAlias?.toLowerCase() === term),
                )
              ? []
              : people
                    .filter((p) => p.handle.toLowerCase() === term)
                    .slice(0, 1);
    return { rows, music, groups, listeners };
}

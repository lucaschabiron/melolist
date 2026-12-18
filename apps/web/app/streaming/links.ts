export const names = {
    apple: "Apple Music",
    spotify: "Spotify",
    deezer: "Deezer",
    youtube: "YouTube Music",
    tidal: "TIDAL",
};
export type Provider = keyof typeof names;
export type Kind = "artist" | "album" | "track";
export type Matches = Partial<Record<Provider, string>>;

// Providers never get to supply a destination URL. Use only a validated
// identifier of the right kind, or clearly offer a search instead.
export function destination(
    provider: Provider,
    kind: Kind,
    query: string,
    id?: string,
) {
    const term = encodeURIComponent(query);
    const numeric = typeof id === "string" && /^[1-9]\d{0,17}$/.test(id);
    let href: string | undefined, search: string;
    switch (provider) {
        case "apple":
            if (numeric)
                href = `https://music.apple.com/${kind === "track" ? "song" : kind}/${id}`;
            search = "https://music.apple.com/search?term=" + term;
            break;
        case "spotify":
            if (typeof id === "string" && /^[A-Za-z0-9]{22}$/.test(id))
                href = `https://open.spotify.com/${kind}/${id}`;
            search = "https://open.spotify.com/search/" + term;
            break;
        case "deezer":
            if (numeric) href = `https://www.deezer.com/${kind}/${id}`;
            search = "https://www.deezer.com/search/" + term;
            break;
        case "tidal":
            if (numeric) href = `https://tidal.com/browse/${kind}/${id}`;
            search = "https://listen.tidal.com/search?q=" + term;
            break;
        case "youtube":
            if (typeof id === "string") {
                if (kind === "artist" && /^UC[\w-]{22}$/.test(id))
                    href = "https://music.youtube.com/channel/" + id;
                if (kind === "album" && /^OLAK5uy_[\w-]{20,60}$/.test(id))
                    href = "https://music.youtube.com/playlist?list=" + id;
                if (kind === "track" && /^[\w-]{11}$/.test(id))
                    href = "https://music.youtube.com/watch?v=" + id;
            }
            search = "https://music.youtube.com/search?q=" + term;
    }
    return { href: href ?? search, direct: !!href };
}

export function isProvider(value: unknown): value is Provider {
    return typeof value === "string" && Object.hasOwn(names, value);
}

// A regular link can open a new tab even when the catalog lookup takes
// longer than the browser's user activation window.
export function listenPath(
    provider: Provider,
    kind: Kind,
    id: string,
    query: string,
) {
    return (
        "/api/listen?" +
        new URLSearchParams({ provider, kind, id, q: query.slice(0, 512) })
    );
}

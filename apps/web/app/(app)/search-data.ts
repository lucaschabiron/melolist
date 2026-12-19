export const scopes = {
    all: "Top Results",
    artists: "Artists",
    releases: "Albums",
    songs: "Tracks",
    users: "Listeners",
};
export type Scope = keyof typeof scopes;
export type Kind = Exclude<Scope, "all">;

type Artist = {
    id?: string | null;
    mbid: string;
    name: string;
    matchedAlias?: string;
    country?: string | null;
    disambiguation?: string | null;
    imageUrl?: string | null;
};
type Release = {
    id?: string | null;
    mbid: string;
    title: string;
    artistCredit: string;
    releaseType: string;
    secondaryTypes: string[];
    firstReleaseDate: string | null;
    coverArtUrl: string | null;
};
export type Catalog = {
    suggestion?: string;
    topResults?: { id: string; kind: "artist" | "album" | "song" }[];
    songs?: {
        id: string;
        title: string;
        artist: string;
        album: string;
        albumId?: string;
        image: string | null;
    }[];
    artists: Artist[];
    releaseGroups: Release[];
    releasesFirst?: boolean;
};
export type People = {
    users: { handle: string; imageUrl: string | null; bio: string | null }[];
};
export type LibraryPreview = {
    items: {
        releaseGroup: {
            mbid: string | null;
            title: string;
            primaryArtistCredit: string;
            coverArtUrl: string | null;
        };
    }[];
};

type Hit = NonNullable<Catalog["topResults"]>[number];
type Song = NonNullable<Catalog["songs"]>[number];

// Group only tracks that follow a release in the ranking. A stronger
// song match keeps its own place, even when its album also matches.
export function groupTracks(hits: Hit[], songs: Song[] = []) {
    const groups = new Map<string, Song[]>();
    const rank = new Map(hits.map((hit, i) => [hit.kind + hit.id, i]));
    const nested = new Set<string>();
    for (const song of songs) {
        if (!song.albumId) continue;
        const album = rank.get("album" + song.albumId);
        if (
            album === undefined ||
            (rank.get("song" + song.id) ?? Infinity) < album
        )
            continue;
        if (!groups.has(song.albumId)) groups.set(song.albumId, []);
        groups.get(song.albumId)!.push(song);
        nested.add(song.id);
    }
    const results = hits.filter(
        (hit) => hit.kind !== "song" || !nested.has(hit.id),
    );
    return { results, groups };
}

export type Result = {
    matches?: Song[];
    kind: Kind;
    href: string;
    title: string;
    subtitle: string;
    image: string | null;
    label: string;
};

function artwork(url: string | null) {
    return (
        url?.replace(
            /^(https:\/\/coverartarchive\.org\/release-group\/[a-f0-9-]+\/front)$/i,
            "$1-500",
        ) ?? null
    );
}
export function fromLibrary(data?: LibraryPreview): Result[] {
    return (data?.items ?? []).flatMap(({ releaseGroup: g }) =>
        g.mbid
            ? [
                  {
                      kind: "releases" as const,
                      href: "/albums/" + g.mbid,
                      title: g.title,
                      subtitle: g.primaryArtistCredit,
                      label: "Release",
                      image: artwork(g.coverArtUrl),
                  },
              ]
            : [],
    );
}
export function searchTerms(value: string, scope: Scope) {
    const query = value.trim();
    const handle = query.replace(/^@/, "").toLowerCase();
    const peopleOnly = query.startsWith("@") || scope === "users";
    return {
        term: peopleOnly ? handle : query,
        music: !peopleOnly && query.length >= 2 ? query : "",
        user:
            (peopleOnly || scope === "all") && /^[a-z0-9_.]{2,30}$/.test(handle)
                ? handle
                : "",
        scope: peopleOnly ? ("users" as const) : scope,
    };
}
export function arrange(
    query: string,
    scope: Scope,
    catalog?: Catalog,
    people?: People,
) {
    const artists: Result[] = (catalog?.artists ?? []).map((a) => ({
        kind: "artists",
        href: "/artists/" + (a.id ?? a.mbid),
        title: a.name,
        image: a.imageUrl ?? null,
        label: "Artist",
        subtitle:
            [
                a.matchedAlias ? "Matched " + a.matchedAlias : a.disambiguation,
                a.country,
            ]
                .filter(Boolean)
                .join(" · ") || "Artist",
    }));

    const songs: Result[] = (catalog?.songs ?? []).map((s) => ({
        kind: "songs",
        href: "/tracks/" + s.id,
        title: s.title,
        image: artwork(s.image),
        label: "Track",
        subtitle: s.artist + " · " + s.album,
    }));
    const releases: Result[] = (catalog?.releaseGroups ?? []).map((r) => {
        const type =
            r.releaseType === "ep"
                ? "EP"
                : r.releaseType.charAt(0).toUpperCase() +
                  r.releaseType.slice(1);
        const secondary = r.secondaryTypes.filter(
            (t) => t.toLowerCase() !== r.releaseType,
        );
        return {
            kind: "releases",
            href: "/albums/" + (r.id ?? r.mbid),
            title: r.title,
            image: artwork(r.coverArtUrl),
            label: type,
            subtitle: [
                r.artistCredit,
                r.firstReleaseDate?.slice(0, 4),
                ...secondary,
            ]
                .filter(Boolean)
                .join(" · "),
        };
    });
    const users: Result[] = (people?.users ?? []).map((u) => ({
        kind: "users",
        href: "/profile/" + encodeURIComponent(u.handle),
        title: "@" + u.handle,
        image: u.imageUrl,
        label: "Listener",
        subtitle: u.bio?.trim() || "MeloList listener",
    }));
    const groups = { artists, releases, users, songs };
    if (scope !== "all")
        return {
            top: undefined,
            sections: [{ kind: scope, results: groups[scope] }],
        };
    if (catalog?.topResults) {
        const index = new Map(
            [...artists, ...releases, ...songs].map((r) => [r.href, r]),
        );
        const paths = {
            song: "/tracks/",
            artist: "/artists/",
            album: "/albums/",
        };
        const { results, groups } = groupTracks(
            catalog.topResults,
            catalog.songs,
        );
        const mixed: Result[] = results.flatMap((hit) => {
            const row = index.get(paths[hit.kind] + hit.id);
            if (!row) return [];
            return hit.kind === "album"
                ? { ...row, matches: groups.get(hit.id) }
                : row;
        });
        const handle = query.toLowerCase();
        if (!mixed.length) mixed.push(...users.slice(0, 3));
        else if (
            users[0]?.title === "@" + handle &&
            !mixed.some((r) => r.title.toLowerCase() === handle)
        )
            mixed.unshift(users[0]);
        return { top: mixed.shift(), mixed, sections: [] };
    }
    const order: Kind[] = catalog?.releasesFirst
        ? ["releases", "songs", "artists", "users"]
        : ["artists", "songs", "releases", "users"];
    const value = query.toLowerCase();
    const exactHandle = users[0]?.title === "@" + value;
    const musicMatch = [artists[0], releases[0], songs[0]].some(
        (r) => r?.title.toLowerCase() === value,
    );
    const first =
        exactHandle && !musicMatch
            ? "users"
            : (order.find((k) => groups[k][0]?.title.toLowerCase() === value) ??
              order.find((k) => groups[k].length));
    const top = first ? groups[first].shift() : undefined;
    // Show one strong match, then prioritize other kinds before more of the same.
    const sections = [
        ...order.filter((k) => k !== first),
        ...(first ? [first] : []),
    ]
        .filter((k) => groups[k].length)
        .map((kind) => ({ kind, results: groups[kind] }));
    return { top, sections };
}

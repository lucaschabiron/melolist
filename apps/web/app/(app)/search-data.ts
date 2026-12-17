export const scopes = {
    all: "All",
    artists: "Artists",
    releases: "Releases",
    users: "Users",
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

export type Result = {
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
                      href: "/release-groups/" + g.mbid,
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
            href: "/release-groups/" + (r.id ?? r.mbid),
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
        label: "User",
        subtitle: u.bio?.trim() || "MeloList user",
    }));
    const groups = { artists, releases, users };
    if (scope !== "all")
        return {
            top: undefined,
            sections: [{ kind: scope, results: groups[scope] }],
        };
    const order: Kind[] = catalog?.releasesFirst
        ? ["releases", "artists", "users"]
        : ["artists", "releases", "users"];
    const value = query.toLowerCase();
    const exactHandle = users[0]?.title === "@" + value;
    const musicMatch = [artists[0], releases[0]].some(
        (r) => r?.title.toLowerCase() === value,
    );
    const first =
        exactHandle && !musicMatch
            ? "users"
            : order.find((k) => groups[k].length);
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

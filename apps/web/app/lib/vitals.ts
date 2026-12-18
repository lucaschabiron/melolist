// Fixed dimensions only. Never send titles, IDs, queries or literal URLs.
const labels: Record<string, string> = {
    "": "home",
    welcome: "home",
    discover: "discover",
    library: "library",
    artist: "artist",
    artists: "artist",
    album: "album",
    "release-groups": "album",
    track: "track",
    tracks: "track",
    profile: "profile",
    listener: "profile",
    rankings: "rankings",
    charts: "charts",
    community: "community",
    list: "community",
    review: "community",
    guides: "guides",
    "new-releases": "releases",
};
export function pageGroup(path: string) {
    const section = path.split("/")[1];
    return section !== undefined && Object.hasOwn(labels, section)
        ? labels[section]
        : undefined;
}
export const pages = new Set(Object.values(labels));
export const metrics = ["LCP", "INP", "CLS", "FCP", "TTFB"];
export type Sample = {
    page: string;
    screen: string;
    connection: string;
    values: Record<string, number>;
};
export function validSample(data: unknown): data is Sample {
    if (!data || typeof data !== "object" || Object.keys(data).length !== 4)
        return false;
    const { page, screen, connection, values } = data as Sample;
    if (
        !pages.has(page) ||
        !["small", "large"].includes(screen) ||
        !["slow", "fast", "unknown"].includes(connection)
    )
        return false;
    if (!values || typeof values !== "object" || Array.isArray(values))
        return false;
    const entries = Object.entries(values);
    return (
        entries.length > 0 &&
        entries.every(
            ([key, value]) =>
                metrics.includes(key) &&
                Number.isFinite(value) &&
                value >= 0 &&
                value <= (key === "CLS" ? 100 : 120000),
        )
    );
}

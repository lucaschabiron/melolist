export function discoverHref(query: string, filter = "all") {
    return (
        "/discover?q=" +
        encodeURIComponent(query) +
        (filter === "all" ? "" : "&type=" + encodeURIComponent(filter))
    );
}

const routes = { artist: "artists", album: "albums", track: "tracks" };
export function memberPath(path: string) {
    const occurrence =
        /^\/track\/(?:[^/?#]*~)?([a-f0-9-]{36})(\?track=[a-f0-9-]{36})$/i.exec(
            path,
        );
    if (occurrence) return "/tracks/" + occurrence[1] + occurrence[2];
    const match =
        /^\/(artist|album|track)\/(?:[^/?#]*~)?([a-f0-9-]{36})$/i.exec(path);
    if (match)
        return "/" + routes[match[1] as keyof typeof routes] + "/" + match[2];
    return path.replace(/^\/listener\//, "/profile/");
}

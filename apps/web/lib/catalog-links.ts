const routes = { artist: "artists", album: "release-groups", track: "tracks" };
export function memberPath(path: string) {
    const match =
        /^\/(artist|album|track)\/(?:[^/?#]*~)?([a-f0-9-]{36})$/i.exec(path);
    if (match)
        return "/" + routes[match[1] as keyof typeof routes] + "/" + match[2];
    return path.replace(/^\/listener\//, "/profile/");
}

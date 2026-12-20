import { rankedResults } from "../../lib/ranked-search";
import type { Data } from "../../lib/public-music";

export function discoverResults(data: Data, query: string, active: string) {
    const people = data.people ?? [];
    const { rows, music, groups, listeners } = rankedResults(query, {
        artists: data.artists ?? [],
        albums: data.albums ?? [],
        songs: data.songs ?? [],
        people,
        topResults: data.topResults,
    });
    return {
        list:
            active === "all"
                ? music
                : rows.filter((r) => r.kind + "s" === active),
        listeners:
            active === "listeners" ? people : active === "all" ? listeners : [],
        groups,
        hasResults: rows.length > 0 || people.length > 0,
    };
}

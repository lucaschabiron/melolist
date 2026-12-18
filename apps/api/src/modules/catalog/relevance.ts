import { db, sql } from "@melolist/db";
import {
    SEARCH_SECTION_LIMIT as limit,
    type CatalogSearchArtistResult as Artist,
    type CatalogSearchReleaseGroupResult as Album,
} from "@melolist/musicbrainz";
import { edits } from "./ranking";
import { discoverable } from "../user/social";

export type Signals = {
    artistWeights?: Map<string, number>;
    albumWeights?: Map<string, number>;
    pairs?: Set<string>;
    artists: Artist[];
    releaseGroups: Album[];
};
const words = (s: string) =>
    s
        .toLowerCase()
        .normalize("NFKD")
        .replace(/(?<=\p{Script=Latin})\p{M}+/gu, "")
        .normalize("NFC")
        .replace(/[\s.,'’"/:!?&+_()‐‑–—-]+/g, " ")
        .trim();
const fold = (s: string) =>
    words(s).replace(/ /g, "") || s.toLowerCase().trim();
const boost = (n: number, cap: number) =>
    Math.min(cap, 2 * Math.log2(1 + Math.max(0, n)));

// Keep lexical tiers far enough apart that popularity cannot bury exact hits.
export function textRelevance(query: string, label: string) {
    const q = fold(query),
        key = fold(label);
    if (!q || !key) return 0;
    if (q === key) return 130;
    const bare = words(label)
        .replace(/^(?:the|a|an) /, "")
        .replace(/ /g, "");
    if (bare === q) return 126;
    if (key.startsWith(q) || bare.startsWith(q))
        return 92 + (5 * q.length) / key.length;
    if (q.length < 3) return 0;
    const tokens = words(query).split(" ").filter(Boolean);
    const target = words(label).split(" ");
    if (tokens.length && tokens.every((t) => target.includes(t)))
        return (
            84 + (8 * tokens.length) / Math.max(target.length, tokens.length)
        );
    if (q.length >= 4 && q.length <= 128) {
        const max = q.length >= 8 ? 2 : 1;
        const distance = edits(q, key, max);
        if (distance <= max) return 99 - distance * 5;
        if (
            tokens.length > 1 &&
            tokens.every((t) => target.some((w) => w.startsWith(t)))
        )
            return 79;
        if (key.includes(q)) return 65;
        if (q.length >= 6 && edits(q, key.slice(0, q.length), 1) === 1)
            return 60;
    }
    return 0;
}
function pairScore(query: string, artist: string, title: string) {
    const q = fold(query);
    const a = fold(artist),
        t = fold(title);
    if (!a || !t || q === a || q === t) return 0;
    if (q === a + t || q === t + a) return 174;
    const parts = words(query).split(" ");
    if (parts.length < 2 || parts.length > 14) return 0;
    let score = 0;
    for (let i = 1; i < parts.length; i++) {
        const left = parts.slice(0, i).join(" "),
            right = parts.slice(i).join(" ");
        for (const [name, album] of [
            [left, right],
            [right, left],
        ] as const) {
            const x = textRelevance(name, artist);
            if (x < 85) continue;
            const y = textRelevance(album, title);
            if (
                y >= 80 &&
                (x >= 125 || y >= 125) &&
                (album.length > 1 || y >= 125)
            )
                score = Math.max(score, x + y >= 250 ? 170 : 142);
        }
    }
    return score;
}
// Only aggregate public listeners for the shortlist. Nothing about individual
// listeners or counts is included in the search response.
async function listeners(artists: Artist[], albums: Album[]) {
    const ids = [
        ...new Set(
            [...artists, ...albums].flatMap((x) => (x.id ? [x.id] : [])),
        ),
    ];
    if (!ids.length) return new Map<string, number>();
    const keys = sql.join(
        ids.map((id) => sql`${id}::uuid`),
        sql`,`,
    );
    const { rows } = await db.execute<{ id: string; n: number }>(sql`
        SELECT coalesce(g.id,g.artist_id) AS id,count(DISTINCT l.user_id)::int n
        FROM release_group g JOIN user_library_item l ON l.release_group_id=g.id
        JOIN "user" u ON u.id=l.user_id LEFT JOIN user_profile p ON p."userId"=u.id
        WHERE (g.id IN (${keys}) OR g.artist_id IN (${keys})) AND ${discoverable}
            AND NOT l.archived AND l.heard AND g.removed_at IS NULL AND g.merged_into_id IS NULL
        GROUP BY GROUPING SETS ((g.id),(g.artist_id))`);
    return new Map(rows.map((r) => [r.id, r.n]));
}

function order<T extends { mbid: string }>(rows: T[], score: (x: T) => number) {
    const unique = new Map(rows.map((r) => [r.mbid, r]));
    return [...unique.values()]
        .map((item) => ({ item, score: score(item) }))
        .filter((x) => x.score > 0)
        .sort(
            (a, b) =>
                b.score - a.score || a.item.mbid.localeCompare(b.item.mbid),
        )
        .slice(0, limit * 2);
}
export function rankResults(
    query: string,
    s: Signals,
    publicListeners = new Map<string, number>(),
) {
    const publicBoost = (id: string | null) =>
        id ? boost(publicListeners.get(id) ?? 0, 7) : 0;
    const artists = order(s.artists, (a) => {
        const text = Math.max(
            textRelevance(query, a.name),
            a.matchedAlias ? textRelevance(query, a.matchedAlias) - 4 : 0,
            a.sortName ? textRelevance(query, a.sortName) - 5 : 0,
        );
        const paired = s.releaseGroups.some(
            (r) => r.artist?.mbid === a.mbid && s.pairs?.has(r.mbid),
        );
        if (!text && !paired) return 0;
        return (
            Math.max(text, paired ? 75 : 0) +
            boost(s.artistWeights?.get(a.mbid) ?? 0, 21) +
            publicBoost(a.id)
        );
    });
    const directArtist =
        artists[0] && textRelevance(query, artists[0].item.name) >= 126;
    const albums = order(s.releaseGroups, (r) => {
        const title = textRelevance(query, r.title);
        const name = r.artist?.name ?? r.artistCredit;
        const artist = Math.max(
            textRelevance(query, name),
            textRelevance(query, r.artistCredit),
            artists.find((a) => a.item.mbid === r.artist?.mbid)?.score ?? 0,
        );
        const pair = directArtist
            ? 0
            : Math.max(
                  pairScore(query, name, r.title),
                  s.pairs?.has(r.mbid) ? 108 : 0,
              );
        const relevance = Math.max(title, pair, artist * 0.66);
        if (!relevance) return 0;
        const studio =
            r.releaseType === "album" &&
            !r.secondaryTypes.some((k) =>
                /live|compilation|remix|demo|interview/i.test(k),
            );
        // An artist query should surface that artist's records, even when
        // unrelated releases happen to have the exact same title.
        const byTopArtist =
            directArtist && r.artist?.mbid === artists[0]?.item.mbid;
        const focus =
            byTopArtist && studio && !r.secondaryTypes.length ? 160 : 0;
        return (
            Math.max(relevance, focus) +
            boost(s.albumWeights?.get(r.mbid) ?? 0, 15) +
            publicBoost(r.id) +
            (studio ? 5 : 0)
        );
    });
    return {
        artists: artists.map((x) => x.item),
        releaseGroups: albums.map((x) => x.item),
        releasesFirst:
            !!albums.length &&
            !directArtist &&
            (!artists.length || albums[0]!.score > artists[0]!.score),
    };
}
export async function mergeCatalog(
    query: string,
    nativeArtists: Artist[],
    nativeAlbums: Album[],
    snapshot: Signals | null,
) {
    const artists = [...nativeArtists, ...(snapshot?.artists ?? [])];
    const releaseGroups = [...nativeAlbums, ...(snapshot?.releaseGroups ?? [])];
    return rankResults(
        query,
        { ...snapshot, artists, releaseGroups },
        await listeners(artists, releaseGroups),
    );
}

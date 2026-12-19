import { db, sql } from "@melolist/db";
import {
    SEARCH_SECTION_LIMIT as limit,
    type CatalogSearchArtistResult as Artist,
    type CatalogSearchReleaseGroupResult as Album,
} from "@melolist/musicbrainz";
import { chartSongs, searchSongs, type SongCandidate } from "./songs";
import { edits } from "./ranking";
import { discoverable } from "../user/social";

export type Signals = {
    artistWeights?: Map<string, number>;
    albumAudience?: Map<string, number>;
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

type Hit<T> = {
    item: T;
    score: number;
    reach: number;
    match: number;
    label: string;
    artistKey: string;
    parent?: string;
};
type Entry = { id: string; kind: "artist" | "album" | "song" };
const compare = <T>(a: Hit<T>, b: Hit<T>) =>
    b.score - a.score || b.match - a.match || a.label.localeCompare(b.label);
const unique = <T extends { mbid: string }>(items: T[]) => [
    ...new Map(items.map((item) => [item.mbid, item])).values(),
];

// Popularity is logarithmic and bounded. Edition counts are only a weak
// proxy when there isn't a measured audience for this work yet.
function reach(score: number | undefined, editions: number) {
    return score ? Math.min(39, score * 2.15) : boost(editions, 14);
}
function creditMatch(
    query: string,
    name: string,
    credit: string,
    alias?: string,
) {
    return Math.max(
        textRelevance(query, name),
        textRelevance(query, credit),
        alias ? textRelevance(query, alias) - 4 : 0,
    );
}
function key(title: string) {
    return fold(
        title.replace(
            /\s*[(\[]?(?:\d{4} )?remaster(?:ed)?(?: \d{4})?[)\]]?$/i,
            "",
        ),
    );
}

// Rank once for all clients. Category tabs keep the long tail, while the
// mixed list has a confidence cutoff and discounts repeated versions.
function mix(candidates: Hit<Entry>[]) {
    const pool = candidates.sort(compare);
    const leader = pool[0];
    if (!leader) return [];
    const result: Entry[] = [];
    const seen = new Set<string>();
    const floor = leader.score - (leader.match >= 142 ? 23 : 43);
    const counts = new Map<string, number>();
    const adjusted = (hit: Hit<Entry>) =>
        hit.score -
        2.5 * (counts.get(hit.item.kind) ?? 0) -
        (hit.parent ? 2 * (counts.get(hit.parent) ?? 0) : 0);
    // Greedily re-rank the short list. Similar scores should show breadth,
    // while large relevance differences still beat the repetition penalty.
    while (pool.length) {
        pool.sort((a, b) => adjusted(b) - adjusted(a));
        const hit = pool.shift()!;
        if (hit.score < floor) continue;
        if (
            hit !== leader &&
            leader.reach >= 18 &&
            hit.reach < Math.max(9, leader.reach * 0.5) &&
            hit.match < 142
        )
            continue;
        if (hit !== leader && hit.match < leader.match * 0.6) continue;
        const identity = [
            hit.item.kind,
            hit.item.kind === "artist" ? "" : hit.artistKey,
            hit.label,
        ].join("/");
        if (seen.has(identity)) continue;
        seen.add(identity);
        for (const k of [hit.item.kind, hit.parent])
            if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
        result.push(hit.item);
        if (result.length >= 12) break;
    }
    return result;
}
export function rankResults(
    query: string,
    s: Signals,
    publicListeners = new Map<string, number>(),
    songs: SongCandidate[] = [],
) {
    const local = (id: string | null) =>
        id ? boost(publicListeners.get(id) ?? 0, 7) : 0;
    const artistReach = new Map<string, number>();
    const aliases = new Map(s.artists.map((a) => [a.mbid, a.matchedAlias]));
    const artists: Hit<Artist>[] = [],
        albums: Hit<Album>[] = [],
        tracks: Hit<SongCandidate>[] = [];
    const q = fold(query);
    for (const r of unique(s.releaseGroups)) {
        const artistKey = r.artist?.mbid ?? r.artistCredit;
        const name = r.artist?.name ?? r.artistCredit;
        const audience = reach(
            s.albumAudience?.get(r.mbid),
            s.albumWeights?.get(r.mbid) ?? 0,
        );
        artistReach.set(
            artistKey,
            Math.max(artistReach.get(artistKey) ?? 0, audience),
        );
        const title = textRelevance(query, r.title);
        const credit = creditMatch(
            query,
            name,
            r.artistCredit,
            aliases.get(artistKey),
        );
        const pair = Math.max(
            pairScore(query, name, r.title),
            s.pairs?.has(r.mbid) ? 108 : 0,
        );
        const studio = r.releaseType === "album" && !r.secondaryTypes.length;
        const match = Math.max(title, pair, credit * (studio ? 0.8 : 0.66));
        if (!match) continue;
        const quality = studio ? 3 : r.secondaryTypes.length ? -6 : 0;
        const score = match + audience + local(r.id) + quality;
        albums.push({
            item: r,
            score,
            reach: audience,
            match,
            label: key(r.title),
            artistKey,
        });
    }
    for (const t of songs) {
        const { artistKey } = t;
        const audience = Math.min(44, t.audience * 1.96);
        artistReach.set(
            artistKey,
            Math.max(artistReach.get(artistKey) ?? 0, audience),
        );
        const credit = creditMatch(
            query,
            t.artist,
            t.artist,
            aliases.get(artistKey),
        );
        const title = textRelevance(query, t.title);
        const match = Math.max(
            title,
            pairScore(query, t.artist, t.title),
            pairScore(query, t.album, t.title) - 3,
            credit * 0.84,
            textRelevance(query, t.album) * 0.71,
        );
        if (match <= 0) continue;
        const score =
            match +
            audience +
            (t.studio ? 2 : -4) +
            Math.min(3, t.albumAudience * 0.2);
        tracks.push({
            item: t,
            score,
            match,
            reach: audience,
            label: key(t.title),
            parent: t.albumKey,
            artistKey,
        });
    }
    for (const a of unique(s.artists)) {
        const match = Math.max(
            creditMatch(query, a.name, a.name, a.matchedAlias),
            a.sortName ? textRelevance(query, a.sortName) - 5 : 0,
            s.releaseGroups.some(
                (r) => r.artist?.mbid === a.mbid && s.pairs?.has(r.mbid),
            )
                ? 75
                : 0,
        );
        if (!match) continue;
        const weight = boost(s.artistWeights?.get(a.mbid) ?? 0, 27);
        const audience = Math.max(weight, artistReach.get(a.mbid) ?? 0);
        const score =
            match + audience + local(a.id) + (fold(a.name) === q ? 9 : 2);
        artists.push({
            item: a,
            score,
            reach: audience,
            match,
            label: fold(a.name),
            artistKey: a.mbid,
        });
    }
    const take = <T>(hits: Hit<T>[]) => hits.sort(compare).slice(0, limit * 2);
    const a = take(artists),
        b = take(albums);
    const seen = new Set<string>();
    const c = take(
        tracks.sort(compare).filter((h) => {
            const id = h.artistKey + "/" + h.label;
            if (seen.has(id)) return false;
            seen.add(id);
            return true;
        }),
    );
    const displayedSongs = new Set(c.map((h) => h.artistKey + "/" + h.label));
    const topResults = mix([
        ...a.map((h) => ({
            ...h,
            item: { kind: "artist" as const, id: h.item.id ?? h.item.mbid },
        })),
        ...b
            .filter(
                (h) =>
                    h.item.releaseType !== "single" ||
                    !displayedSongs.has(h.artistKey + "/" + h.label),
            )
            .map((h) => ({
                ...h,
                artistKey: fold(h.item.artistCredit),
                item: { kind: "album" as const, id: h.item.id ?? h.item.mbid },
            })),
        ...c.map((h) => ({
            ...h,
            artistKey: fold(h.item.artist),
            item: { kind: "song" as const, id: h.item.id },
        })),
    ]);
    return {
        artists: a.map((h) => h.item),
        releaseGroups: b.map((h) => h.item),
        songs: c.map(
            ({ item: { id, title, artist, album, albumKey, image } }) => ({
                id,
                title,
                artist,
                album,
                albumId:
                    b.find((a) => a.item.mbid === albumKey)?.item.id ??
                    albumKey,
                image,
            }),
        ),
        topResults,
        releasesFirst: !!b.length && (!a.length || b[0]!.score > a[0]!.score),
    };
}

// Only suggest real catalogue names. Compare the entire phrase before the
// category limits or popularity scores can hide a less common title.
export function closestLabel(query: string, labels: string[]) {
    const q = fold(query);
    const tokens = words(query).split(" ");
    let limit = Math.min(4, Math.floor(q.length / 4));
    let best: string | undefined;
    for (const label of labels) {
        const key = fold(label);
        if (Math.abs(q.length - key.length) > limit) continue;
        const target = words(label).split(" ");
        if (
            tokens.length === 1
                ? !key.startsWith(q.slice(0, 3))
                : !tokens.some((t) => t.length >= 4 && target.includes(t))
        )
            continue;
        const distance = edits(q, key, limit);
        if (distance <= limit) {
            best = label;
            limit = distance - 1;
        }
    }
    return best;
}

export async function mergeCatalog(
    query: string,
    nativeArtists: Artist[],
    nativeAlbums: Album[],
    snapshot: Signals | null,
    withSongs = false,
    originalQuery = query,
) {
    const artists = unique([...nativeArtists, ...(snapshot?.artists ?? [])]);
    const releaseGroups = unique([
        ...nativeAlbums,
        ...(snapshot?.releaseGroups ?? []),
    ]);
    const ids = (items: { id: string | null }[]) =>
        items.flatMap((x) => (x.id ? [x.id] : [])).slice(0, 5);
    const [counts, songs, chart] = await Promise.all([
        listeners(artists, releaseGroups),
        withSongs
            ? searchSongs(
                  query,
                  ids(artists),
                  ids(
                      releaseGroups.filter(
                          (r) => textRelevance(query, r.title) >= 90,
                      ),
                  ),
              )
            : [],
        withSongs
            ? chartSongs(
                  query,
                  artists.slice(0, 6).map((a) => a.mbid),
                  releaseGroups
                      .filter((r) => textRelevance(query, r.title) >= 90)
                      .slice(0, 6)
                      .map((r) => r.mbid),
              )
            : [],
    ]);
    const signals = { ...snapshot, artists, releaseGroups };
    const tracks = [
        ...new Map([...chart, ...songs].map((s) => [s.id, s])).values(),
    ];
    const results = rankResults(query, signals, counts, tracks);
    const broader = query !== originalQuery;
    if (
        !withSongs ||
        query.startsWith("@") ||
        (!broader && results.topResults.length)
    )
        return { ...results, suggestion: undefined };

    const suggestion = closestLabel(originalQuery, [
        ...artists.map((a) => a.name),
        ...releaseGroups.map((r) => r.title),
        ...tracks.map((t) => t.title),
    ]);
    if (suggestion)
        return {
            ...rankResults(suggestion, signals, counts, tracks),
            suggestion,
        };
    return {
        ...results,
        suggestion: broader && results.topResults.length ? query : undefined,
    };
}

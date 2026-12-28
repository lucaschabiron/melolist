import { db, sql } from "@melolist/db";
import { getRedis } from "@melolist/musicbrainz";
import { hasCatalog, localOnly } from "./hybrid";
import { localAlbum, localArtist, resolveRecording } from "./identity";

type Kind = "artist" | "album" | "track";
type Links = Partial<
    Record<"apple" | "spotify" | "deezer" | "tidal" | "youtube", string>
>;
type Target = {
    kind: Kind;
    mbid: string;
    title: string;
    artist?: string;
    year?: string;
    albumId?: string;
    album?: string;
    ms?: number | null;
    deezer?: string;
};
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

// Resolve only catalogued entities. Never pass a request parameter, user
// search, or an account identifier to a streaming provider.
async function target(kind: Kind, id: string): Promise<Target | null> {
    if (!uuid.test(id)) return null;
    if (kind === "track") {
        const rec = await resolveRecording(id);
        if (!rec) return null;
        const {
            rows: [row],
        } = await db.execute<{
            mbid: string;
            artist: string;
            title: string;
            album: string;
            year: string;
        }>(sql`
            WITH credits AS (
                SELECT g.primary_artist_credit artist,t.title,g.title album,g.first_release_date issued FROM release_track t
                JOIN release_medium m ON m.id=t.medium_id JOIN release r ON r.id=m.release_id
                JOIN release_group g ON g.id=r.release_group_id JOIN artist a ON a.id=g.artist_id
                WHERE t.recording_id=${rec.id} AND g.removed_at IS NULL AND g.merged_into_id IS NULL
                    AND r.removed_at IS NULL AND r.merged_into_id IS NULL AND a.removed_at IS NULL AND a.merged_into_id IS NULL
                UNION ALL SELECT artist,title,album,issued FROM chart_recording WHERE recording_id=${rec.id}
            ) SELECT i.external_id mbid,c.artist,c.title,c.album,left(c.issued::text,4) AS year FROM catalog_identifier i CROSS JOIN credits c
            WHERE i.recording_id=${rec.id} AND i.provider='musicbrainz' AND i.kind='recording' ORDER BY c.issued ASC NULLS LAST,c.artist,c.album,i.external_id LIMIT 1`);
        return row
            ? { ...row, kind, ms: rec.lengthMs, title: rec.title ?? row.title }
            : null;
    }
    if (kind === "artist") {
        const a = await localArtist(id);
        if (a)
            return a.musicbrainzId && !a.removedAt && !a.mergedIntoId
                ? {
                      kind,
                      mbid: a.musicbrainzId,
                      title: a.name,
                      deezer: a.profile?.photo?.deezerId,
                  }
                : null;
    } else {
        const g = await localAlbum(id);
        if (g)
            return g.musicbrainzId && !g.removedAt && !g.mergedIntoId
                ? {
                      kind,
                      albumId: g.id,
                      mbid: g.musicbrainzId,
                      title: g.title,
                      artist: g.primaryArtistCredit,
                      year: g.firstReleaseDate?.slice(0, 4),
                  }
                : null;
    }
    if (!(await hasCatalog())) return null;
    const {
        rows: [row],
    } = await db.execute<{
        mbid: string;
        title: string;
        artist?: string;
        year?: string;
    }>(
        kind === "artist"
            ? sql`SELECT mbid,name title FROM mb_catalog.artist WHERE mbid=${id}`
            : sql`SELECT g.mbid,g.title,coalesce(g.credit,a.name) artist,left(g.issued::text,4) AS year
            FROM mb_catalog.album g JOIN mb_catalog.artist a ON a.mbid=g.artist_mbid WHERE g.mbid=${id}`,
    );
    return row ? { ...row, kind } : null;
}

// Wikidata properties for each type, keyed by the corresponding MusicBrainz identity.
const properties = {
    artist: {
        source: 434,
        apple: 2850,
        spotify: 1902,
        deezer: 2722,
        tidal: 4576,
        youtube: 2397,
    },
    album: {
        source: 436,
        apple: 2281,
        spotify: 2205,
        deezer: 2723,
        tidal: 4577,
        youtube: 4300,
    },
    track: {
        source: 4404,
        apple: 10110,
        spotify: 2207,
        deezer: 2724,
        tidal: 4578,
        youtube: 1651,
    },
};
type Binding = {
    item: { value: string };
    p: { value: string };
    id: { value: string };
};
export function fromWikidata(kind: Kind, rows: Binding[]) {
    const links: Links = {};
    if (new Set(rows.map((r) => r.item.value)).size !== 1) return links;
    const { source: _, ...ids } = properties[kind];
    for (const key of Object.keys(ids) as (keyof Links)[]) {
        const hits = new Set(
            rows
                .filter((r) => r.p.value.endsWith("/P" + ids[key]))
                .map((r) => r.id.value),
        );
        if (hits.size === 1) links[key] = hits.values().next().value;
    }
    return links;
}

const normalize = (s: string) =>
    s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
type Collection = {
    collectionId: number;
    collectionName: string;
    artistName: string;
    releaseDate: string;
};
export function appleAlbum(target: Target, rows: Collection[]) {
    if (!target.artist || !target.year) return;
    const matches = rows.filter(
        (a) =>
            Number.isSafeInteger(a.collectionId) &&
            a.collectionId > 0 &&
            normalize(a.artistName) === normalize(target.artist!) &&
            normalize(a.collectionName) === normalize(target.title) &&
            a.releaseDate?.slice(0, 4) === target.year,
    );
    const ids = new Set(matches.map((a) => String(a.collectionId)));
    if (ids.size === 1) return ids.values().next().value;
}
type Match = {
    recording_mbid: string;
    artist_name: string;
    track_name: string;
    apple_music_track_ids?: string[];
    spotify_track_ids?: string[];
};
export function fromRecording(
    target: Target,
    rows: Match[],
    service: "apple" | "spotify",
) {
    const matches = rows.filter(
        (r) =>
            r.recording_mbid === target.mbid &&
            normalize(r.track_name) === normalize(target.title) &&
            target.artist &&
            normalize(r.artist_name) === normalize(target.artist),
    );
    const ids = new Set(
        matches.flatMap(
            (r) =>
                (service === "apple"
                    ? r.apple_music_track_ids
                    : r.spotify_track_ids) ?? [],
        ),
    );
    if (ids.size === 1) return ids.values().next().value;
}

type Song = Pick<
    Collection,
    "artistName" | "collectionName" | "releaseDate"
> & {
    trackId: number;
    trackName: string;
    trackTimeMillis: number;
};
export function appleTrack(target: Target, rows: Song[]) {
    const { artist, album, title, year, ms } = target;
    if (!artist || !album || !year || !ms || ms <= 0) return;
    const ids = new Set(
        rows
            .filter(
                (r) =>
                    Number.isSafeInteger(r.trackId) &&
                    r.trackId > 0 &&
                    normalize(r.artistName) === normalize(artist) &&
                    normalize(r.collectionName) === normalize(album) &&
                    normalize(r.trackName) === normalize(title) &&
                    r.releaseDate?.slice(0, 4) === year &&
                    Number.isSafeInteger(r.trackTimeMillis) &&
                    Math.abs(r.trackTimeMillis - ms) <= 2000,
            )
            .map((r) => String(r.trackId)),
    );
    if (ids.size === 1) return ids.values().next().value;
}

// An album ID on Wikidata may have been retired. Check the album returned
// by Apple for a known recording too, within the same iTunes lookup.
async function firstRecording(albumId: string) {
    const {
        rows: [row],
    } = await db.execute<{ mbid: string }>(sql`
        SELECT t.recording_mbid mbid FROM release r
        JOIN release_medium m ON m.release_id=r.id
        JOIN release_track t ON t.medium_id=m.id
        WHERE r.release_group_id=${albumId} AND r.removed_at IS NULL AND r.merged_into_id IS NULL
          AND t.recording_mbid IS NOT NULL
        ORDER BY (r.status='official') DESC NULLS LAST,r.release_date,m.position,t.position LIMIT 1`);
    return row?.mbid;
}
// Do not let a conflicting provider ID silently replace a matched song.
// Album IDs from Wikidata are candidates for the catalogue lookup only.
export function mergeLinks(kind: Kind, matched: Links, wiki: Links): Links {
    const links = { ...matched, ...wiki };
    if (kind === "album") {
        if (matched.apple) links.apple = matched.apple;
        else delete links.apple;
    } else if (
        kind === "track" &&
        matched.apple &&
        wiki.apple &&
        matched.apple !== wiki.apple
    ) {
        delete links.apple;
    }
    return links;
}

async function lookup(item: Target) {
    let unavailable = false;
    const signal = AbortSignal.timeout(4200);
    async function read<T>(url: string, body?: object): Promise<T> {
        const response = await fetch(url, {
            method: body ? "POST" : "GET",
            body: body ? JSON.stringify(body) : undefined,
            signal,
            headers: {
                "User-Agent": "MeloList/1.0 (https://melolist.com)",
                Accept: "application/json",
                ...(body ? { "Content-Type": "application/json" } : {}),
            },
        });
        if (!response.ok) throw Error("Unavailable");
        return (await response.json()) as T;
    }
    const recordings = (provider: "apple" | "spotify", mbid: string) => {
        const name = provider === "apple" ? "apple-music" : provider;
        return read<Match[]>(
            "https://labs.api.listenbrainz.org/" + name + "-id-from-mbid/json",
            [{ recording_mbid: mbid }],
        );
    };
    const { source, ...ids } = properties[item.kind];
    const query = `SELECT ?item ?p ?id WHERE { ?item wdt:P${source} "${item.mbid}" . VALUES ?p { ${Object.values(
        ids,
    )
        .map((id) => "wdt:P" + id)
        .join(" ")} } ?item ?p ?id . } LIMIT 30`;
    const links: Links = {};
    if (item.deezer) links.deezer = item.deezer;
    const jobs: Promise<void>[] = [];
    const wiki: Promise<Links> = read<{ results: { bindings: Binding[] } }>(
        "https://query.wikidata.org/sparql?format=json&query=" +
            encodeURIComponent(query),
    )
        .then((data) => fromWikidata(item.kind, data.results.bindings))
        .catch(() => {
            unavailable = true;
            return {};
        });
    if (item.kind === "track") {
        for (const provider of ["apple", "spotify"] as const) {
            jobs.push(
                recordings(provider, item.mbid)
                    .catch(() => {
                        unavailable = true;
                        return [];
                    })
                    .then(async (data) => {
                        links[provider] = fromRecording(item, data, provider);
                        if (
                            provider === "apple" &&
                            !links.apple &&
                            item.ms &&
                            item.album &&
                            item.year &&
                            item.artist
                        ) {
                            const term = encodeURIComponent(
                                (
                                    item.artist +
                                    " " +
                                    item.title +
                                    " " +
                                    item.album
                                ).slice(0, 180),
                            );
                            const songs = await read<{ results: Song[] }>(
                                "https://itunes.apple.com/search?entity=song&limit=12&term=" +
                                    term,
                            );
                            links.apple = appleTrack(item, songs.results);
                        }
                    }),
            );
        }
    }
    if (item.kind === "album" && item.year && item.artist) {
        jobs.push(
            (async () => {
                const mbid =
                    item.albumId && (await firstRecording(item.albumId));
                const tracks = mbid
                    ? await recordings("apple", mbid).catch(() => {
                          unavailable = true;
                          return [];
                      })
                    : [];
                const trackIds =
                    tracks.find((t) => t.recording_mbid === mbid)
                        ?.apple_music_track_ids ?? [];
                const candidates = [(await wiki).apple, ...trackIds]
                    .filter((id) => id && /^\d+$/.test(id))
                    .slice(0, 12);
                const path = candidates.length
                    ? "lookup?id=" + candidates.join(",")
                    : "search?entity=album&limit=12&term=" +
                      encodeURIComponent(
                          (item.artist + " " + item.title).slice(0, 180),
                      );
                const data = await read<{ results: Collection[] }>(
                    "https://itunes.apple.com/" + path,
                );
                links.apple = appleAlbum(item, data.results);
            })(),
        );
    }
    const results = await Promise.allSettled(jobs);
    return {
        links: mergeLinks(item.kind, links, await wiki),
        unavailable:
            unavailable || results.some((r) => r.status === "rejected"),
    };
}

const pending = new Map<string, Promise<Links>>();
export async function streamingLinks(kind: Kind, id: string): Promise<Links> {
    if (localOnly() || !uuid.test(id)) return {};
    const item = await target(kind, id);
    if (!item || !uuid.test(item.mbid)) return {};
    // Previous track matches may contain an overwritten Apple ID.
    const version = kind === "track" ? "v3" : "v2";
    const key = "listen:" + version + ":" + kind + ":" + item.mbid;
    const active = pending.get(key);
    if (active) return active;
    const task = (async () => {
        const redis = getRedis();
        const [cached, hint] =
            item.kind === "artist"
                ? await redis.mget(key, "catalog:services:" + item.mbid)
                : [await redis.get(key), null];
        const verified: Links = hint ? JSON.parse(hint) : {};
        if (item.deezer) verified.deezer = item.deezer;
        if (cached) return { ...verified, ...JSON.parse(cached) } as Links;
        // Bound public cache misses across replicas. Searches are always
        // available even if a provider is offline or the quota runs out.
        const minute = "listen:quota:" + Math.floor(Date.now() / 60000);
        const count = await redis.incr(minute);
        if (count === 1) await redis.expire(minute, 120);
        if (count > 18) return verified;
        const { links, unavailable } = await lookup(item);
        const ttl = unavailable
            ? 300
            : Object.values(links).some(Boolean)
              ? 7 * 86400
              : 21600;
        await redis.set(key, JSON.stringify(links), "EX", ttl);
        const result = { ...verified, ...links };
        console.info(
            JSON.stringify({
                message: "catalog.streaming",
                entity: kind,
                matched: Number(Object.values(result).some(Boolean)),
            }),
        );
        return result;
    })();
    pending.set(key, task);
    try {
        return await task;
    } finally {
        pending.delete(key);
    }
}

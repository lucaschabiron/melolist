import { db, sql } from "@melolist/db";
import {
    SEARCH_SECTION_LIMIT as limit,
    coverArtUrl,
    type CatalogSearchArtistResult,
    type CatalogSearchReleaseGroupResult,
} from "@melolist/musicbrainz";
import {
    ranked,
    escapePattern,
    swaps,
    type Candidate,
    type Match,
} from "./ranking";

const comma = sql`, `;
const union = sql` UNION ALL `;
const list = (values: string[]) =>
    sql.join(
        values.map((v) => sql`${v}`),
        comma,
    );
const prefix = (s: string) => escapePattern(s) + "%";

const sources = [
    {
        type: "artist",
        table: sql`mb_catalog.artist`,
        label: sql`name`,
        weight: sql`popularity`,
        key: sql`mb_catalog.fold(name)`,
        popular: sql`popularity >= 40`,
        fuzzy: sql`popularity >= 3`,
    },
    {
        type: "alias",
        table: sql`mb_catalog.alias`,
        label: sql`label`,
        weight: sql`popularity`,
        key: sql`k`,
        popular: sql`popularity >= 40`,
        fuzzy: sql`popularity >= 10`,
    },
    {
        type: "album",
        table: sql`mb_catalog.album`,
        label: sql`title`,
        weight: sql`editions`,
        key: sql`mb_catalog.fold(title)`,
        popular: sql`editions >= 10`,
        fuzzy: sql`editions >= 2`,
    },
] as const;

type Source = (typeof sources)[number];
function select(s: Source, key = s.key) {
    return sql`SELECT mbid, ${s.label} AS label, ${s.weight} AS weight,
                ${key} AS k, ${s.type}::text AS source FROM ${s.table}`;
}

// Don't let a lexical LIMIT bury well-known artists behind hundreds of
// near-identical names. Independently sample the full and popular indexes.
async function prefixes(raw: string, term: string) {
    const queries = sources.flatMap((s) => {
        // Preserve literal punctuation-only names such as !!! without
        // asking the compact indexes for the empty prefix.
        if (!term) {
            if (s.type === "alias") return [];
            const key = sql`left(immutable_unaccent(lower(${s.label})),128) COLLATE "C"`;
            return [
                sql`(${select(s, key)} WHERE ${key} LIKE ${prefix(raw)}
                ORDER BY ${key}, ${s.weight} DESC LIMIT 48)`,
            ];
        }
        const parts = [];
        for (const article of s.type === "artist" ? ["", "the "] : [""]) {
            const key =
                s.type === "alias"
                    ? s.key
                    : sql`left(immutable_unaccent(lower(${s.label})),128) COLLATE "C"`;
            const input = s.type === "alias" ? term : raw;
            parts.push(sql`(${select(s)} WHERE ${key} LIKE ${prefix(article + input)}
                ORDER BY ${key}, ${s.weight} DESC LIMIT 48)`);
            const compact = article.trim() + term;
            parts.push(sql`(${select(s)} WHERE ${s.popular} AND ${s.key} COLLATE "C" LIKE ${prefix(compact)}
                ORDER BY ${s.weight} DESC LIMIT 24)`);
        }
        return parts;
    });
    return (await db.execute<Candidate>(sql.join(queries, union))).rows;
}

// A transposition can lose most of a short name's trigrams. Probe the
// existing equality indexes before asking GIN for a broader candidate set.
async function transpositions(term: string, raw: string) {
    const variants = swaps(term);
    const spellings = swaps(raw);
    const queries = sources.flatMap((s) => {
        const parts = [];
        if (spellings.length && s.type !== "alias") {
            parts.push(sql`(${select(s)} WHERE left(immutable_unaccent(lower(${s.label})),128) COLLATE "C" IN (${list(spellings)})
               ORDER BY ${s.weight} DESC LIMIT 12)`);
        }
        if (variants.length)
            parts.push(sql`(${select(s)} WHERE ${s.popular} AND
            ${s.key} COLLATE "C" IN (${list(variants)}) ORDER BY ${s.weight} DESC LIMIT 12)`);
        return parts;
    });
    if (!queries.length) return [];
    return (await db.execute<Candidate>(sql.join(queries, union))).rows;
}

async function approximate(term: string) {
    const queries = sources.flatMap((s) => [
        sql`(${select(s)} WHERE ${s.fuzzy} AND ${s.key} % ${term}
            ORDER BY similarity(${s.key},${term}) DESC, ${s.weight} DESC LIMIT 32)`,
        sql`(${select(s)} WHERE ${s.fuzzy} AND ${s.key} LIKE ${"%" + prefix(term)}
            ORDER BY ${s.weight} DESC LIMIT 16)`,
    ]);
    return (await db.execute<Candidate>(sql.join(queries, union))).rows;
}

// Try exact artist names at either end of the input. Look up only their
// discographies through the artist_mbid index, never a full catalog join.
async function combined(raw: string) {
    const words = raw.replace(/\s+[-–—:/]\s+/g, " ").split(" ");
    if (words.length < 2 || words.length > 14) return [];
    const splits = [];
    for (let i = 1; i < words.length; i++) {
        const a = words.slice(0, i).join(" "),
            b = words.slice(i).join(" ");
        for (const [name, title] of [
            [a, b],
            [b, a],
        ] as const) {
            if (name.length >= 2)
                splits.push(sql`(${name}::text,${title}::text)`);
        }
    }
    if (!splits.length) return [];
    return (
        await db.execute<{ mbid: string; artist: string; exact: boolean }>(sql`
        WITH parts(name,title) AS (VALUES ${sql.join(splits, comma)}),
        artists AS MATERIALIZED (
            SELECT DISTINCT x.mbid,mb_catalog.fold(p.title) AS title,x.popularity
            FROM parts p CROSS JOIN LATERAL (
                (SELECT mbid,popularity FROM mb_catalog.artist
                 WHERE left(immutable_unaccent(lower(name)),128) COLLATE "C"=p.name
                 ORDER BY popularity DESC LIMIT 3)
                UNION ALL
                (SELECT mbid,popularity FROM mb_catalog.artist
                 WHERE popularity>=40 AND mb_catalog.fold(name) COLLATE "C" IN
                    (mb_catalog.fold(p.name),'the'||mb_catalog.fold(p.name))
                 ORDER BY popularity DESC LIMIT 3)
                UNION ALL
                (SELECT mbid,popularity FROM mb_catalog.alias
                 WHERE k=mb_catalog.fold(p.name) ORDER BY popularity DESC LIMIT 3)
            ) x ORDER BY x.popularity DESC LIMIT 16
        )
        , by_artist AS (
        SELECT g.mbid,a.mbid AS artist,mb_catalog.fold(g.title)=a.title AS exact,
            g.editions,a.popularity
        FROM artists a CROSS JOIN LATERAL (
            SELECT mbid,title,editions FROM mb_catalog.album
            WHERE artist_mbid=a.mbid AND a.title<>'' AND (
                starts_with(mb_catalog.fold(title),a.title)
                OR (length(a.title)>=4 AND (strpos(mb_catalog.fold(title),a.title)>0
                     OR similarity(mb_catalog.fold(title),a.title)>=0.43)))
            ORDER BY (mb_catalog.fold(title)=a.title) DESC, editions DESC LIMIT 8
        ) g),
        -- The other direction catches a typo in the artist with an exact title.
        by_title AS (
            SELECT g.mbid,a.mbid AS artist,false AS exact,g.editions,a.popularity
            FROM parts p CROSS JOIN LATERAL (
                SELECT mbid,artist_mbid,editions FROM mb_catalog.album
                WHERE left(immutable_unaccent(lower(title)),128) COLLATE "C"=p.title
                ORDER BY editions DESC LIMIT 12
            ) g JOIN mb_catalog.artist a ON a.mbid=g.artist_mbid
            WHERE length(p.name)>=4 AND similarity(mb_catalog.fold(a.name),mb_catalog.fold(p.name))>=0.45
        )
        SELECT * FROM (SELECT * FROM by_artist UNION ALL SELECT * FROM by_title) candidates
        ORDER BY exact DESC,editions DESC,popularity DESC LIMIT 24`)
    ).rows;
}

async function artistDetails(ids: string[], matches: Match[]) {
    if (!ids.length) return [];
    const { rows } = await db.execute<CatalogSearchArtistResult>(sql`
        SELECT p.id,a.mbid,a.name,coalesce(a.sort_name,a.name) AS "sortName",a.comment AS disambiguation,
            a.country, p.image_url AS "imageUrl", 'local' AS source,true AS seeded
        FROM mb_catalog.artist a LEFT JOIN artist p ON p.musicbrainz_id=a.mbid
        WHERE a.mbid IN (${list(ids)}) AND p.removed_at IS NULL AND p.merged_into_id IS NULL`);
    return rows
        .sort((a, b) => ids.indexOf(a.mbid) - ids.indexOf(b.mbid))
        .map((row) => {
            const match = matches.find((m) => m.mbid === row.mbid);
            return match?.source === "alias"
                ? { ...row, matchedAlias: match.label }
                : row;
        });
}

type AlbumRow = {
    id: string | null;
    mbid: string;
    title: string;
    kind: CatalogSearchReleaseGroupResult["releaseType"];
    secondary: string[] | null;
    issued: string | null;
    credit: string | null;
    artist_mbid: string;
    name: string;
    cover_art_url: string | null;
    audience: number | null;
    editions: number;
};
async function albumDetails(
    titles: Match[],
    artists: Match[],
    pairs: Awaited<ReturnType<typeof combined>>,
    weights: Map<string, number>,
    audience: Map<string, number>,
) {
    const ids = [
        ...new Set([
            ...pairs.map((p) => p.mbid),
            ...titles.slice(0, 20).map((m) => m.mbid),
        ]),
    ];
    const related = artists.slice(0, 3);
    const parts = [];
    if (ids.length)
        parts.push(
            sql`SELECT * FROM mb_catalog.album WHERE mbid IN (${list(ids)})`,
        );
    for (const a of related)
        parts.push(sql`(SELECT * FROM mb_catalog.album WHERE artist_mbid=${a.mbid}
        ORDER BY (kind='album' AND coalesce(cardinality(secondary),0)=0) DESC, editions DESC, issued, mbid LIMIT 24)`);
    if (!parts.length) return [];
    const { rows } = await db.execute<AlbumRow>(sql`
        WITH candidates AS (${sql.join(parts, union)})
        SELECT DISTINCT ON (g.mbid) p.id,g.mbid,g.artist_mbid,a.name,g.credit,g.title,g.kind,g.secondary,
            g.issued::text,p.cover_art_url,g.editions,s.score AS audience FROM candidates g
        LEFT JOIN catalog_audience s ON s.kind='album' AND s.mbid=g.mbid
        JOIN mb_catalog.artist a ON a.mbid=g.artist_mbid
        LEFT JOIN release_group p ON p.musicbrainz_id=g.mbid WHERE p.removed_at IS NULL AND p.merged_into_id IS NULL`);
    for (const row of rows) {
        weights.set(row.mbid, row.editions);
        if (row.audience) audience.set(row.mbid, row.audience);
    }
    return rows.map(
        (r): CatalogSearchReleaseGroupResult => ({
            id: r.id,
            mbid: r.mbid,
            title: r.title,
            artistCredit: r.credit ?? r.name,
            artist: { mbid: r.artist_mbid, name: r.name },
            releaseType: r.kind,
            secondaryTypes: r.secondary ?? [],
            firstReleaseDate: r.issued,
            coverArtUrl: r.cover_art_url ?? coverArtUrl(r.mbid),
            source: "local",
            seeded: true,
        }),
    );
}

export async function rankedSearch(query: string) {
    const {
        rows: [q],
    } = await db.execute<{ raw: string; term: string }>(sql`
        SELECT immutable_unaccent(lower(${query})) AS raw,mb_catalog.fold(${query}) AS term`);
    const { raw, term: compact } = q!;
    const term = compact || raw;
    const [rows, combinations] = await Promise.all([
        prefixes(raw, compact),
        combined(raw),
    ]);
    let matches = ranked(rows, term);
    // A real artist/title can itself be split into an unrelated artist
    // and a partial album name. Keep the whole name in that case.
    const pairs = matches.some((m) => m.k === term && m.score >= 100)
        ? combinations.filter((pair) => pair.exact)
        : combinations;
    if (
        term.length >= 4 &&
        term.length <= 64 &&
        /[\p{L}\p{N}]{3}/u.test(term) &&
        !pairs.length &&
        !matches.some((m) => m.score >= 90)
    ) {
        const swapped = await transpositions(term, raw);
        matches = ranked([...rows, ...swapped], term);
        if (!matches.some((m) => m.score >= 82)) {
            matches = ranked(
                [...rows, ...swapped, ...(await approximate(term))],
                term,
            );
        }
    }
    const artists = matches.filter((m) => m.source !== "album");
    const albums = matches.filter((m) => m.source === "album");
    const ids = [
        ...new Set([
            ...pairs.map((p) => p.artist),
            ...artists.map((m) => m.mbid),
        ]),
    ].slice(0, limit * 2);
    const albumAudience = new Map<string, number>();
    const albumWeights = new Map<string, number>();
    const [details, releaseGroups] = await Promise.all([
        artistDetails(ids, artists),
        albumDetails(albums, artists, pairs, albumWeights, albumAudience),
    ]);
    const releasesFirst =
        releaseGroups.length > 0 &&
        (pairs.length > 0 ||
            !details.length ||
            (albums[0]?.score ?? 0) > (artists[0]?.score ?? 0));
    return {
        artists: details,
        releaseGroups,
        releasesFirst,
        artistWeights: new Map(artists.map((a) => [a.mbid, a.weight])),
        albumWeights,
        albumAudience,
        pairs: new Set(pairs.map((p) => p.mbid)),
    };
}

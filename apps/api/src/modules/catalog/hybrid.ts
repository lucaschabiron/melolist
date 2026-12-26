import { localAlbum } from "./identity";
import {
    duplicateKey,
    promotionOnly,
    bootlegOnly,
    discographyColumns,
} from "./editions";
import { discography, type DiscographyRow } from "./discography";
import { artistCredits } from "./credits";
import { rankedSearch } from "./ranked-search";
import { db, sql, releaseGroup, userLibraryItem } from "@melolist/db";
import {
    coverArtUrl,
    SEARCH_SECTION_LIMIT,
    type CatalogSearchArtistResult,
    type CatalogSearchReleaseGroupResult,
} from "@melolist/musicbrainz";

export const localOnly = () => process.env.CATALOG_LOCAL_ONLY === "true";

// The importer publishes the entire schema in one transaction. Keep the
// existing cache and remote path available on installations without a dump.
export async function hasCatalog() {
    if (localOnly()) return false;
    const { rows } = await db.execute<{ ready: boolean }>(
        sql`SELECT to_regclass('mb_catalog.album') IS NOT NULL AS ready`,
    );
    return rows[0]?.ready === true;
}

type Album = {
    cover_art_url: string | null;
    mbid: string;
    title: string;
    kind: CatalogSearchReleaseGroupResult["releaseType"];
    secondary: string[] | null;
    issued: string | null;
    credit: string | null;
    artist_mbid: string;
    name: string;
};

// Cache only music candidates. Listener counts, profiles and visibility
// checks stay live. Share identical in-flight requests, including across tabs.
const snapshots = new Map<
    string,
    { until: number; result: ReturnType<typeof loadSnapshot> }
>();
export function searchSnapshot(query: string) {
    if (localOnly()) return Promise.resolve(null);
    const now = Date.now();
    const hit = snapshots.get(query);
    if (hit && hit.until > now) return hit.result;
    snapshots.delete(query);
    if (snapshots.size >= 128) snapshots.delete(snapshots.keys().next().value!);
    const result = loadSnapshot(query);
    snapshots.set(query, { until: now + 30000, result });
    const remove = () => {
        if (snapshots.get(query)?.result === result) snapshots.delete(query);
    };
    void result.then((value) => {
        if (!value) remove();
    }, remove);
    return result;
}
async function loadSnapshot(query: string) {
    if (localOnly()) return null;
    const {
        rows: [state],
    } = await db.execute<{ ready: boolean; installed: boolean }>(
        sql`SELECT to_regclass('mb_catalog.album') IS NOT NULL AS ready,
            to_regclass('mb_catalog.alias') IS NOT NULL AS installed`,
    );
    if (!state?.ready) return null;
    if (state.installed) return rankedSearch(query);
    // Previous snapshots remain usable while aliases and indexes are loading.
    // Fold accents before escaping wildcard characters. The expression,
    // collation and order match the bounded btree scans in hybrid/indexes.sql.
    const {
        rows: [key],
    } = await db.execute<{ term: string }>(sql`
        SELECT immutable_unaccent(lower(${query})) AS term`);
    const term = key!.term;
    const prefix = term.replace(/[\\%_]/g, "\\$&") + "%";
    const nameKey = sql`left(immutable_unaccent(lower(name)),128) COLLATE "C"`;
    const titleKey = sql`left(immutable_unaccent(lower(title)),128) COLLATE "C"`;
    const { rows: artists } = await db.execute<CatalogSearchArtistResult>(sql`
        WITH candidates AS (
            (SELECT *, ${nameKey} AS k FROM mb_catalog.artist
             WHERE ${nameKey} LIKE ${prefix} ORDER BY ${nameKey}, popularity DESC LIMIT 128)
            UNION ALL
            (SELECT *, ${nameKey} AS k FROM mb_catalog.artist
             WHERE ${nameKey} LIKE ${"the " + prefix} ORDER BY ${nameKey}, popularity DESC LIMIT 64)
        )
        SELECT p.id,c.mbid,c.name, coalesce(c.sort_name,c.name) AS "sortName", p.image_url AS "imageUrl",
            c.comment AS disambiguation,c.country, 'local' AS source, true AS seeded
        FROM candidates c LEFT JOIN artist p ON p.musicbrainz_id=c.mbid
        WHERE p.removed_at IS NULL AND p.merged_into_id IS NULL ORDER BY (k = ${term}) DESC, (k = ${"the " + term}) DESC,
            popularity DESC, k, mbid LIMIT ${SEARCH_SECTION_LIMIT}`);
    // Include albums from matching artists, even if the title doesn't match.
    const ids = sql.join(
        artists.slice(0, 3).map((a) => sql`${a.mbid}::uuid`),
        sql`, `,
    );
    const { rows } = await db.execute<Album>(sql`
        WITH matches AS (
            (SELECT *, (${titleKey} = ${term})::int * 2 AS score
             FROM mb_catalog.album WHERE ${titleKey} LIKE ${prefix}
             ORDER BY ${titleKey}, editions DESC LIMIT 128)
            ${
                artists.length
                    ? sql`UNION ALL
            (SELECT *, CASE WHEN artist_mbid = ${artists[0]!.mbid}::uuid THEN 1 ELSE 0 END AS score
             FROM mb_catalog.album WHERE artist_mbid IN (${ids})
             ORDER BY editions DESC LIMIT 64)`
                    : sql``
            }
        ), ranked AS (
            SELECT DISTINCT ON (mbid) * FROM matches ORDER BY mbid, score DESC
        )
        SELECT cached.cover_art_url, g.mbid, g.artist_mbid, a.name, g.credit, g.title, g.kind, g.secondary, g.issued::text
        FROM ranked g JOIN mb_catalog.artist a ON a.mbid = g.artist_mbid
        LEFT JOIN release_group cached ON cached.musicbrainz_id=g.mbid
        ORDER BY g.score DESC, g.editions DESC, g.issued, g.mbid LIMIT ${SEARCH_SECTION_LIMIT}`);
    const releaseGroups: CatalogSearchReleaseGroupResult[] = rows.map((r) => ({
        id: null,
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
    }));
    return { artists, releaseGroups, releasesFirst: !artists.length };
}

export async function snapshotArtist(mbid: string) {
    if (!(await hasCatalog())) return null;
    const { rows } =
        await db.execute(sql`SELECT p.id, a.mbid AS "musicbrainzId",
        a.name, coalesce(a.sort_name,a.name) AS "sortName", a.comment AS disambiguation,
        a.country, a.founded AS "foundedYear", a.dissolved AS "dissolvedYear",
        p.image_url AS "imageUrl", p.profile_seed_status AS "profileSeedStatus",
        p.bio, p.profile, p.last_fetched_at AS "lastFetchedAt"
        FROM mb_catalog.artist a LEFT JOIN artist p ON p.musicbrainz_id=a.mbid
        WHERE a.mbid=${mbid}`);
    return rows[0] ?? null;
}

type SnapshotRow = DiscographyRow & {
    musicbrainzId: string;
    coverArtUrl: string | null;
    credit: string | null;
    libraryStatus?: string | null;
    myRating?: number | null;
};

const memberColumns = {
    libraryStatus: sql<
        string | null
    >`CASE WHEN ${userLibraryItem.heard} THEN 'Listened'
        WHEN ${userLibraryItem.wanted} THEN 'Want to listen'
        WHEN ${userLibraryItem.favorite} THEN 'Favorite'
        WHEN ${userLibraryItem.owned} THEN 'Owned' END`,
    myRating: sql<number | null>`${userLibraryItem.rating} / 10.0::float`,
};

function libraryMatch(albumId: ReturnType<typeof sql>, userId: string) {
    return sql`${userLibraryItem.releaseGroupId}=${albumId} AND ${userLibraryItem.userId}=${userId}
        AND NOT ${userLibraryItem.archived}`;
}

// Load the same complete set for both readers. Never join library data
// for a public request. A cached group keeps its local link and artwork.
async function snapshotRows(mbid: string, userId?: string) {
    const credits = artistCredits(mbid);
    const library = userId
        ? sql`, ${memberColumns.libraryStatus} AS "libraryStatus", ${memberColumns.myRating} AS "myRating"`
        : sql``;
    const join = userId
        ? sql`LEFT JOIN ${userLibraryItem} ON ${libraryMatch(sql`cached.id`, userId)}`
        : sql``;
    const { rows } = await db.execute<SnapshotRow>(sql`
        SELECT cached.id, g.mbid AS "musicbrainzId", g.title, kind AS "releaseType", cached.cover_art_url AS "coverArtUrl",
            secondary AS "secondaryTypes", issued::text AS "firstReleaseDate", g.editions, g.credit,
            ${duplicateKey(sql`g.mbid`)} AS "duplicateKey",
            ${promotionOnly(sql`cached.id`, sql`g.mbid`)} AS "promotionOnly",
            ${bootlegOnly(sql`cached.id`, sql`g.mbid`)} AS "bootlegOnly",
            ${credits.secondary(sql`g.mbid`)} AS "secondaryCredit"
            ${library}
        FROM mb_catalog.album g LEFT JOIN release_group cached ON cached.musicbrainz_id=g.mbid
        ${join}
        WHERE (g.artist_mbid=${mbid} OR ${credits.includes(sql`g.mbid`)})
        AND cached.removed_at IS NULL AND cached.merged_into_id IS NULL`);
    return rows;
}

export async function artistDiscography(
    source: { mbid: string | null; localId?: string; snapshot: boolean },
    query: { canonical?: string; type?: string } = {},
    userId?: string,
) {
    const { mbid, localId, snapshot } = source;
    const credits = artistCredits(mbid);
    const rows = snapshot && mbid ? await snapshotRows(mbid, userId) : [];
    const lookup = db
        .select({
            ...discographyColumns,
            ...(userId ? memberColumns : {}),
            secondaryCredit: credits.secondary(
                sql`${releaseGroup.musicbrainzId}`,
            ),
        })
        .from(releaseGroup)
        .where(
            sql`(${releaseGroup.artistId}=${localId ?? null} OR ${credits.includes(sql`${releaseGroup.musicbrainzId}`)})
          AND ${releaseGroup.removedAt} IS NULL AND ${releaseGroup.mergedIntoId} IS NULL
          AND EXISTS (SELECT FROM artist a WHERE a.id=${releaseGroup.artistId}
            AND a.removed_at IS NULL AND a.merged_into_id IS NULL)`,
        );
    const native = await (userId
        ? lookup.leftJoin(
              userLibraryItem,
              libraryMatch(sql`${releaseGroup.id}`, userId),
          )
        : lookup);
    const included = new Set(rows.map((r) => r.musicbrainzId));
    const extra = native.filter(
        (r) => !r.musicbrainzId || !included.has(r.musicbrainzId),
    );
    const canonical = query.canonical === "true";
    const sorted = discography(
        [
            ...rows.map((r) => ({
                ...r,
                coverArtUrl: r.coverArtUrl ?? coverArtUrl(r.musicbrainzId),
            })),
            ...extra.map((r) => ({
                ...r,
                credit: r.primaryArtistCredit,
                editions: undefined,
            })),
        ],
        canonical,
    );
    return canonical || !query.type
        ? sorted
        : sorted.filter((r) => r.releaseType === query.type);
}

// Allocate app IDs only for selected albums. Never replace existing cache
// rows, user references or an edition fetch already in progress.
export async function resolveAlbum(mbid: string) {
    const cached = await localAlbum(mbid);
    if (cached || !(await hasCatalog())) return cached;
    await cacheSnapshotAlbums([mbid]);
    return localAlbum(mbid);
}

export async function cacheSnapshotAlbums(ids: string[]) {
    if (!ids.length) return;
    const batch = sql.join(
        ids.map((id) => sql`(${id}::uuid,${coverArtUrl(id)}::text)`),
        sql`, `,
    );
    await db.transaction(async (tx) => {
        await tx.execute(sql`
            INSERT INTO artist (musicbrainz_id,name,sort_name,disambiguation,country,founded_year,dissolved_year)
            SELECT DISTINCT a.mbid,a.name,coalesce(a.sort_name,a.name),a.comment,a.country,a.founded,a.dissolved
            FROM mb_catalog.artist a JOIN mb_catalog.album g ON g.artist_mbid=a.mbid
            JOIN (VALUES ${batch}) pick(id,cover) ON pick.id=g.mbid ORDER BY a.mbid ON CONFLICT (musicbrainz_id) DO NOTHING`);
        await tx.execute(sql`
            INSERT INTO release_group (musicbrainz_id,artist_id,primary_artist_credit,title,
                release_type,secondary_types,first_release_date,cover_art_url,last_fetched_at,releases_status)
            SELECT g.mbid,a.id,coalesce(g.credit,a.name),g.title,g.kind::release_type,
                coalesce(g.secondary,'{}'),g.issued,pick.cover,now(),'pending'
            FROM mb_catalog.album g JOIN artist a ON a.musicbrainz_id=g.artist_mbid
            JOIN (VALUES ${batch}) pick(id,cover) ON pick.id=g.mbid ORDER BY g.mbid ON CONFLICT (musicbrainz_id) DO NOTHING`);
    });
}

export async function snapshotPicks(
    interests: ReturnType<typeof sql>,
    sample: boolean,
) {
    if (localOnly()) return [];
    const {
        rows: [state],
    } = await db.execute<{ pages: number }>(
        sql`SELECT relpages AS pages FROM pg_class WHERE oid=to_regclass('mb_catalog.album')`,
    );
    if (!state) return [];
    // Sample a few hundred pages daily instead of sorting the entire MB dump.
    // The per-artist selections use the snapshot's discography index.
    const percent = state.pages > 0 ? Math.min(100, 40000 / state.pages) : 0.4;
    const day = Math.floor(Date.now() / 86400000);
    const studio = sql`m.kind='album' AND coalesce(cardinality(m.secondary),0)=0 AND m.issued<=current_date`;
    const { rows } = await db.execute<{
        mbid: string;
        title: string;
        artist: string;
        image: string | null;
        year: number | null;
        familiar: boolean;
        artistId: string;
        genre: null;
        reason: "artist" | "explore";
    }>(sql`
        WITH interests AS (${interests}), favorites AS (
            SELECT a.musicbrainz_id AS artist_mbid FROM interests i JOIN artist a ON a.id=i.artist_id
            WHERE i.affinity>0 AND a.musicbrainz_id IS NOT NULL AND a.removed_at IS NULL AND a.merged_into_id IS NULL
            ORDER BY i.affinity DESC,i.artist_id LIMIT 8
        ), candidates AS (
            SELECT x.*,true AS familiar FROM favorites f CROSS JOIN LATERAL (
                SELECT m.* FROM mb_catalog.album m WHERE m.artist_mbid=f.artist_mbid AND ${studio}
                ORDER BY m.editions DESC,m.mbid LIMIT 16
            ) x
            UNION ALL
            (SELECT m.*,false AS familiar FROM mb_catalog.album m TABLESAMPLE SYSTEM (${percent}) REPEATABLE (${day})
             WHERE ${sample} AND ${studio} AND m.editions>=5 ORDER BY m.editions DESC,m.mbid LIMIT 100)
        )
        SELECT c.mbid,c.title,coalesce(c.credit,a.name) AS artist,coalesce(ar.id,c.artist_mbid) AS "artistId",
            'https://coverartarchive.org/release-group/'||c.mbid||'/front' AS image,
            extract(year from c.issued)::int AS year,c.familiar,null AS genre,
            CASE WHEN c.familiar THEN 'artist' ELSE 'explore' END AS reason
        FROM candidates c JOIN mb_catalog.artist a ON a.mbid=c.artist_mbid
        LEFT JOIN catalog_identifier ref ON ref.provider='musicbrainz' AND ref.kind='artist' AND ref.external_id=c.artist_mbid::text
        LEFT JOIN artist ar ON ar.id=ref.artist_id
        LEFT JOIN interests i ON i.artist_id=ar.id
        WHERE ar.removed_at IS NULL AND ar.merged_into_id IS NULL
          AND (c.familiar OR i.artist_id IS NULL)
          AND NOT EXISTS(SELECT 1 FROM catalog_identifier ref WHERE ref.provider='musicbrainz'
              AND ref.kind='album' AND ref.external_id=c.mbid::text)
        ORDER BY c.familiar DESC,c.editions DESC,c.mbid`);
    return rows;
}

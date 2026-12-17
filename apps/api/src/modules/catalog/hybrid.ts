import { curatedAlbums, discography, type DiscographyRow } from "./discography";
import { rankedSearch } from "./ranked-search";
import { db, sql, eq, releaseGroup } from "@melolist/db";
import {
    coverArtUrl,
    SEARCH_SECTION_LIMIT,
    type CatalogSearchArtistResult,
    type CatalogSearchReleaseGroupResult,
} from "@melolist/musicbrainz";

// The importer publishes the entire schema in one transaction. Keep the
// existing cache and remote path available on installations without a dump.
async function hasCatalog() {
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

export async function searchSnapshot(query: string) {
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
        SELECT NULL AS id, mbid, name, coalesce(sort_name,name) AS "sortName",
            comment AS disambiguation, country, 'local' AS source, true AS seeded
        FROM candidates ORDER BY (k = ${term}) DESC, (k = ${"the " + term}) DESC,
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
    const { rows } = await db.execute(sql`SELECT a.mbid AS "musicbrainzId",
        a.name, coalesce(a.sort_name,a.name) AS "sortName", a.comment AS disambiguation,
        a.country, a.founded AS "foundedYear", a.dissolved AS "dissolvedYear",
        p.image_url AS "imageUrl", p.profile_seed_status AS "profileSeedStatus",
        p.bio, p.profile, p.last_fetched_at AS "lastFetchedAt"
        FROM mb_catalog.artist a LEFT JOIN artist p ON p.musicbrainz_id=a.mbid
        WHERE a.mbid=${mbid}`);
    return rows[0] ?? null;
}

export async function snapshotDiscography(
    mbid: string,
    query: { canonical?: string; type?: string },
    userId: string,
) {
    const canonical = query.canonical === "true";
    const curated = curatedAlbums(mbid);
    const filter = canonical
        ? curated
            ? sql`AND g.mbid IN (${sql.join(
                  [...curated].map((id) => sql`${id}::uuid`),
                  sql`, `,
              )})`
            : sql`AND kind='album' AND coalesce(cardinality(secondary),0)=0`
        : query.type
          ? sql`AND kind=${query.type}`
          : sql``;
    const { rows } = await db.execute<
        DiscographyRow & {
            musicbrainzId: string;
            coverArtUrl: string | null;
        }
    >(sql`
        SELECT g.mbid AS "musicbrainzId", g.title, kind AS "releaseType", cached.cover_art_url AS "coverArtUrl",
            secondary AS "secondaryTypes", issued::text AS "firstReleaseDate", g.editions, g.credit,
            item.status AS "libraryStatus",item.rating / 10.0::float AS "myRating"
        FROM mb_catalog.album g LEFT JOIN release_group cached ON cached.musicbrainz_id=g.mbid
        LEFT JOIN user_library_item item ON item.release_group_id=cached.id AND item.user_id=${userId}
        WHERE artist_mbid=${mbid} ${filter}`);
    return discography(mbid, rows, canonical).map((r) => ({
        ...r,
        coverArtUrl: r.coverArtUrl ?? coverArtUrl(r.musicbrainzId),
    }));
}

// Allocate app IDs only for selected albums. Never replace existing cache
// rows, user references or an edition fetch already in progress.
export async function resolveAlbum(mbid: string) {
    const lookup = async () =>
        (
            await db
                .select()
                .from(releaseGroup)
                .where(eq(releaseGroup.musicbrainzId, mbid))
                .limit(1)
        )[0];
    const cached = await lookup();
    if (cached || !(await hasCatalog())) return cached;
    await db.transaction(async (tx) => {
        await tx.execute(sql`
            INSERT INTO artist (musicbrainz_id,name,sort_name,disambiguation,country,founded_year,dissolved_year)
            SELECT a.mbid,a.name,coalesce(a.sort_name,a.name),a.comment,a.country,a.founded,a.dissolved
            FROM mb_catalog.artist a JOIN mb_catalog.album g ON g.artist_mbid=a.mbid
            WHERE g.mbid=${mbid} ON CONFLICT (musicbrainz_id) DO NOTHING`);
        await tx.execute(sql`
            INSERT INTO release_group (musicbrainz_id,artist_id,primary_artist_credit,title,
                release_type,secondary_types,first_release_date,cover_art_url,last_fetched_at,releases_status)
            SELECT g.mbid,a.id,coalesce(g.credit,a.name),g.title,g.kind::release_type,
                coalesce(g.secondary,'{}'),g.issued,${coverArtUrl(mbid)},now(),'pending'
            FROM mb_catalog.album g JOIN artist a ON a.musicbrainz_id=g.artist_mbid
            WHERE g.mbid=${mbid} ON CONFLICT (musicbrainz_id) DO NOTHING`);
    });
    return lookup();
}

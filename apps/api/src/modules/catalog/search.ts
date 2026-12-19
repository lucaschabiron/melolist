import { mergeCatalog } from "./relevance";
import { localOnly, searchSnapshot } from "./hybrid";
import { escapePattern } from "./ranking";
import { artist, asc, db, desc, eq, releaseGroup, sql } from "@melolist/db";
import {
    dedupeAndLimitByMbid,
    type CatalogSearchArtistResult,
    type CatalogSearchReleaseGroupResult,
    type CatalogSearchResponse,
    mapMusicbrainzArtistSearch,
    mapMusicbrainzReleaseGroupSearch,
    normalizeSearchQuery,
    SEARCH_SECTION_LIMIT,
} from "@melolist/musicbrainz";
import {
    getRedis,
    searchArtists,
    searchReleaseGroups,
} from "@melolist/musicbrainz";

const SEARCH_CACHE_TTL_SECONDS = 3600;

function exactMatchBoost(
    expression: ReturnType<typeof sql>,
    normalizedQuery: string,
) {
    return sql<number>`
        CASE
            WHEN ${expression} = ${normalizedQuery} THEN 1.0
            WHEN ${expression} LIKE ${`${escapePattern(normalizedQuery)}%`} THEN 0.8
            WHEN ${expression} LIKE ${`%${escapePattern(normalizedQuery)}%`} THEN 0.45
            ELSE 0
        END
    `;
}

function searchMatchFilter(
    expression: ReturnType<typeof sql>,
    normalizedQuery: string,
) {
    return sql<boolean>`
        ${expression} LIKE ${`%${escapePattern(normalizedQuery)}%`}
        OR ${expression} % ${normalizedQuery}
        OR word_similarity(${expression}, ${normalizedQuery}) >= 0.45
    `;
}

async function searchLocalArtists(
    normalizedQuery: string,
    nativeOnly = false,
): Promise<CatalogSearchArtistResult[]> {
    const artistName = sql<string>`immutable_unaccent(lower(${artist.name}))`;
    const artistSortName = sql<string>`immutable_unaccent(lower(coalesce(${artist.sortName}, '')))`;

    const searchScore = sql<number>`
        GREATEST(
            ${exactMatchBoost(artistName, normalizedQuery)},
            similarity(${artistName}, ${normalizedQuery}),
            word_similarity(${artistName}, ${normalizedQuery}),
            similarity(${artistSortName}, ${normalizedQuery}) * 0.75,
            word_similarity(${artistSortName}, ${normalizedQuery}) * 0.6
        ) + CASE
            WHEN ${artist.profileSeedStatus} = 'ready' THEN 0.05
            ELSE 0
        END
    `.as("search_score");

    const rows = await db
        .select({
            id: artist.id,
            mbid: artist.musicbrainzId,
            name: artist.name,
            imageUrl: artist.imageUrl,
            sortName: artist.sortName,
            disambiguation: artist.disambiguation,
            country: artist.country,
            seeded: sql<boolean>`${artist.profileSeedStatus} = 'ready'`,
            searchScore,
        })
        .from(artist)
        .where(
            sql<boolean>`
                ${nativeOnly ? sql`(${artist.musicbrainzId} IS NULL OR NOT EXISTS (SELECT 1 FROM mb_catalog.artist snapshot WHERE snapshot.mbid=${artist.musicbrainzId})) AND` : sql``} ${artist.removedAt} IS NULL AND ${artist.mergedIntoId} IS NULL
                AND (
                    ${searchMatchFilter(artistName, normalizedQuery)}
                    OR ${searchMatchFilter(artistSortName, normalizedQuery)}
                )
            `,
        )
        .orderBy(desc(searchScore), asc(artist.name))
        .limit(SEARCH_SECTION_LIMIT);

    return rows.map((row) => ({
        id: row.id,
        mbid: row.mbid ?? row.id,
        name: row.name,
        imageUrl: row.imageUrl,
        sortName: row.sortName ?? null,
        disambiguation: row.disambiguation ?? null,
        country: row.country ?? null,
        source: "local",
        seeded: row.seeded,
    }));
}

async function searchLocalReleaseGroups(
    normalizedQuery: string,
    nativeOnly = false,
): Promise<CatalogSearchReleaseGroupResult[]> {
    const releaseGroupTitle = sql<string>`immutable_unaccent(lower(${releaseGroup.title}))`;
    const releaseGroupArtistCredit = sql<string>`immutable_unaccent(lower(${releaseGroup.primaryArtistCredit}))`;
    const artistName = sql<string>`immutable_unaccent(lower(${artist.name}))`;
    const combined = sql`(${releaseGroupArtistCredit} || ' ' || ${releaseGroupTitle})`;
    const reverse = sql`(${releaseGroupTitle} || ' ' || ${releaseGroupArtistCredit})`;

    const searchScore = sql<number>`
        GREATEST(
            ${exactMatchBoost(releaseGroupTitle, normalizedQuery)},
            ${exactMatchBoost(combined, normalizedQuery)},${exactMatchBoost(reverse, normalizedQuery)},
            similarity(${releaseGroupTitle}, ${normalizedQuery}),
            word_similarity(${releaseGroupTitle}, ${normalizedQuery}),
            similarity(${releaseGroupArtistCredit}, ${normalizedQuery}) * 0.8,
            word_similarity(${releaseGroupArtistCredit}, ${normalizedQuery}) * 0.7,
            similarity(${artistName}, ${normalizedQuery}) * 0.65,
            word_similarity(${artistName}, ${normalizedQuery}) * 0.55
        ) + CASE
            WHEN ${releaseGroup.lastFetchedAt} IS NOT NULL THEN 0.05
            ELSE 0
        END
    `.as("search_score");

    const rows = await db
        .select({
            id: releaseGroup.id,
            mbid: releaseGroup.musicbrainzId,
            title: releaseGroup.title,
            artistCredit: releaseGroup.primaryArtistCredit,
            releaseType: releaseGroup.releaseType,
            secondaryTypes: releaseGroup.secondaryTypes,
            firstReleaseDate: releaseGroup.firstReleaseDate,
            coverArtUrl: releaseGroup.coverArtUrl,
            seeded: sql<boolean>`${releaseGroup.lastFetchedAt} IS NOT NULL`,
            artistMbid: sql<string>`coalesce(${artist.musicbrainzId},${artist.id})`,
            artistName: artist.name,
            searchScore,
        })
        .from(releaseGroup)
        .innerJoin(artist, eq(releaseGroup.artistId, artist.id))
        .where(
            sql<boolean>`
                ${nativeOnly ? sql`(${releaseGroup.musicbrainzId} IS NULL OR NOT EXISTS (SELECT 1 FROM mb_catalog.album snapshot WHERE snapshot.mbid=${releaseGroup.musicbrainzId})) AND` : sql``} ${releaseGroup.removedAt} IS NULL AND ${releaseGroup.mergedIntoId} IS NULL
                AND (
                    ${searchMatchFilter(releaseGroupTitle, normalizedQuery)}
                    ${normalizedQuery.includes(" ") ? sql`OR ${combined} % ${normalizedQuery} OR ${reverse} % ${normalizedQuery}` : sql``}
                    OR ${searchMatchFilter(releaseGroupArtistCredit, normalizedQuery)}
                    OR ${searchMatchFilter(artistName, normalizedQuery)}
                )
            `,
        )
        .orderBy(desc(searchScore), asc(releaseGroup.title))
        .limit(SEARCH_SECTION_LIMIT);

    return rows.map((row) => ({
        id: row.id,
        mbid: row.mbid ?? row.id,
        title: row.title,
        artistCredit: row.artistCredit,
        artist: {
            mbid: row.artistMbid,
            name: row.artistName,
        },
        releaseType: row.releaseType,
        secondaryTypes: row.secondaryTypes ?? [],
        firstReleaseDate: row.firstReleaseDate,
        coverArtUrl: row.coverArtUrl ?? null,
        source: "local",
        seeded: row.seeded,
    }));
}

async function getCachedRemoteArtists(
    query: string,
    normalizedQuery: string,
): Promise<CatalogSearchArtistResult[]> {
    const redis = getRedis();
    const cacheKey = `mb:search:v2:artists:${SEARCH_SECTION_LIMIT}:${normalizedQuery}`;
    const cached = await redis.get(cacheKey);

    if (cached) {
        return JSON.parse(cached) as CatalogSearchArtistResult[];
    }

    const results = mapMusicbrainzArtistSearch(
        await searchArtists(query, SEARCH_SECTION_LIMIT),
    );

    await redis.set(
        cacheKey,
        JSON.stringify(results),
        "EX",
        SEARCH_CACHE_TTL_SECONDS,
    );
    return results;
}

async function getCachedRemoteReleaseGroups(
    query: string,
    normalizedQuery: string,
): Promise<CatalogSearchReleaseGroupResult[]> {
    const redis = getRedis();
    const cacheKey = `mb:search:v2:release-groups:${SEARCH_SECTION_LIMIT}:${normalizedQuery}`;
    const cached = await redis.get(cacheKey);

    if (cached) {
        return JSON.parse(cached) as CatalogSearchReleaseGroupResult[];
    }

    const results = mapMusicbrainzReleaseGroupSearch(
        await searchReleaseGroups(query, SEARCH_SECTION_LIMIT),
    );

    await redis.set(
        cacheKey,
        JSON.stringify(results),
        "EX",
        SEARCH_CACHE_TTL_SECONDS,
    );
    return results;
}

// A failed cache or a slow upstream should not hang the search dialog.
async function fallback<T>(source: Promise<T[]>): Promise<T[]> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            source.catch(() => []),
            new Promise<T[]>((resolve) => {
                timer = setTimeout(() => resolve([]), 2400);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

async function searchLocal(
    normalizedQuery: string,
    originalQuery = normalizedQuery,
) {
    const snapshot = await searchSnapshot(normalizedQuery);
    const hit =
        snapshot && (snapshot.artists.length || snapshot.releaseGroups.length);
    const [nativeArtists, nativeAlbums] = await Promise.all([
        searchLocalArtists(normalizedQuery, !!hit),
        searchLocalReleaseGroups(normalizedQuery, !!hit),
    ]);
    return mergeCatalog(
        normalizedQuery,
        nativeArtists,
        nativeAlbums,
        snapshot,
        true,
        originalQuery,
    );
}

export async function searchCatalog(
    query: string,
    allowRemote = true,
): Promise<CatalogSearchResponse> {
    const trimmedQuery = query.trim();
    const normalizedQuery = normalizeSearchQuery(trimmedQuery)
        .normalize("NFD")
        .replace(/(?<=\p{Script=Latin})\p{M}+/gu, "")
        .normalize("NFC");

    let local = await searchLocal(normalizedQuery);
    if (
        !local.topResults.length &&
        !normalizedQuery.startsWith("@") &&
        normalizedQuery.includes(" ")
    ) {
        // One bounded retry, never a request per word.
        const [anchor] =
            normalizedQuery
                .match(/[\p{L}\p{N}]{4,}/gu)
                ?.sort((a, b) => b.length - a.length) ?? [];
        if (anchor) local = await searchLocal(anchor, normalizedQuery);
    }
    const {
        artists: localArtists,
        releaseGroups: localReleaseGroups,
        releasesFirst,
        songs,
        topResults,
        suggestion,
    } = local;
    // A native hit must not wait on a remote provider or its cache.
    const remote =
        allowRemote &&
        !localOnly() &&
        !songs.length &&
        !localArtists.length &&
        !localReleaseGroups.length;
    const [remoteArtists, remoteReleaseGroups] = await Promise.all([
        remote
            ? fallback(getCachedRemoteArtists(trimmedQuery, normalizedQuery))
            : [],
        remote
            ? fallback(
                  getCachedRemoteReleaseGroups(trimmedQuery, normalizedQuery),
              )
            : [],
    ]);
    const artists = dedupeAndLimitByMbid(
        localArtists,
        remoteArtists,
        SEARCH_SECTION_LIMIT * 2,
    );
    const releaseGroups = dedupeAndLimitByMbid(
        localReleaseGroups,
        remoteReleaseGroups,
        SEARCH_SECTION_LIMIT * 2,
    );

    return {
        query: trimmedQuery,
        suggestion,
        artists,
        topResults: remote ? undefined : topResults,
        songs,
        releaseGroups,
        releasesFirst:
            localArtists.length || localReleaseGroups.length
                ? releasesFirst
                : !artists.length,
        meta: {
            artists: {
                localCount: localArtists.length,
                returnedCount: artists.length,
                usedRemoteFallback: remoteArtists.length > 0,
            },
            releaseGroups: {
                localCount: localReleaseGroups.length,
                returnedCount: releaseGroups.length,
                usedRemoteFallback: remoteReleaseGroups.length > 0,
            },
        },
    };
}

export async function searchCatalogReleaseGroups(query: string) {
    const trimmedQuery = query.trim();
    const normalizedQuery = normalizeSearchQuery(trimmedQuery)
        .normalize("NFD")
        .replace(/(?<=\p{Script=Latin})\p{M}+/gu, "")
        .normalize("NFC");

    const snapshot = await searchSnapshot(normalizedQuery);
    const { releaseGroups: localReleaseGroups } = await mergeCatalog(
        normalizedQuery,
        [],
        await searchLocalReleaseGroups(
            normalizedQuery,
            !!snapshot?.releaseGroups.length,
        ),
        snapshot,
    );
    return {
        query: trimmedQuery,
        releaseGroups: localReleaseGroups.map((r) => ({
            ...r,
            mbid: r.id ?? r.mbid,
        })),
        meta: {
            localCount: localReleaseGroups.length,
            returnedCount: localReleaseGroups.length,
            usedRemoteFallback: false,
        },
    };
}

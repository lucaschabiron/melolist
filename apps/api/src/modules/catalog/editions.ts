import {
    and,
    db,
    eq,
    getTableColumns,
    release,
    releaseGroup,
    sql,
} from "@melolist/db";

const active = sql`${release.removedAt} IS NULL AND ${release.mergedIntoId} IS NULL`;

// Only an official pressing offsets a bootleg. Either source may include
// an edition missing from the other, even one without tracks.
export function bootlegOnly(
    albumId: ReturnType<typeof sql>,
    mbid: ReturnType<typeof sql>,
) {
    return sql<boolean>`(SELECT bool_and(is_bootleg) IS TRUE FROM (
        SELECT ${release.status}='bootleg' AS is_bootleg FROM ${release}
        WHERE ${release.releaseGroupId}=${albumId} AND ${active}
          AND ${release.status} IN ('bootleg','official')
        UNION ALL
        SELECT bootleg_only FROM catalog_bootleg_group b WHERE b.mbid=${mbid}
    ) evidence)`;
}

// Every known edition must be promotional. Even a missing status
// prevents this inference. Ignore retired editions and keep official mixes.
export function promotionOnly(
    albumId: ReturnType<typeof sql>,
    mbid: ReturnType<typeof sql>,
) {
    return sql<boolean>`(SELECT bool_and(promo) IS TRUE FROM (
        SELECT status IS NOT DISTINCT FROM 'promotion' AS promo FROM release
        WHERE release_group_id=${albumId} AND removed_at IS NULL AND merged_into_id IS NULL
        UNION ALL
        SELECT promotion_only FROM catalog_album_evidence WHERE mbid=${mbid}
    ) evidence)`;
}

export function duplicateKey(mbid: ReturnType<typeof sql>) {
    return sql<
        string | null
    >`(SELECT duplicate_key FROM catalog_album_evidence WHERE mbid=${mbid})`;
}

export const discographyColumns = {
    duplicateKey: duplicateKey(sql`${releaseGroup.musicbrainzId}`),
    promotionOnly: promotionOnly(
        sql`${releaseGroup.id}`,
        sql`${releaseGroup.musicbrainzId}`,
    ),
    ...getTableColumns(releaseGroup),
    bootlegOnly: bootlegOnly(
        sql`${releaseGroup.id}`,
        sql`${releaseGroup.musicbrainzId}`,
    ),
};

// PostgreSQL orders the titles for all three readers, including locale-sensitive ties.
const preference = sql`(${release.status}='official') DESC NULLS LAST,
    ${release.releaseDate} ASC NULLS LAST, ${release.title}, ${release.id}`;

export function defaultEdition(albumId: string | ReturnType<typeof sql>) {
    return sql`SELECT ${release.id} FROM ${release}
        WHERE ${release.releaseGroupId}=${albumId} AND ${active}
        AND EXISTS (SELECT FROM release_medium m JOIN release_track t ON t.medium_id=m.id
                    WHERE m.release_id=${release.id})
        ORDER BY ${preference} LIMIT 1`;
}

// A release group can have hundreds of editions. Fetch summary metadata
// together and load the tracks only for the chosen edition.
export async function albumEditions(
    releaseGroupId: string,
    requested?: string,
) {
    const editions = await db
        .select({
            id: release.id,
            musicbrainzId: release.musicbrainzId,
            title: release.title,
            status: release.status,
            country: release.country,
            releaseDate: release.releaseDate,
            formats: sql<
                string[]
            >`array(select distinct format from release_medium where release_id="release"."id" and format is not null order by format)`,
            trackCount: sql<number>`(select count(*)::int from release_medium m join release_track t on t.medium_id=m.id where m.release_id="release"."id")`,
        })
        .from(release)
        .where(and(eq(release.releaseGroupId, releaseGroupId), active))
        .orderBy(preference);
    // Keep an explicit edition even when its tracks are still being imported.
    const choice = requested
        ? editions.find(
              (e) => e.id === requested || e.musicbrainzId === requested,
          )
        : (editions.find((e) => e.trackCount > 0) ?? editions[0]);
    return { editions, choice };
}

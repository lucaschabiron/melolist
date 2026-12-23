import { sql } from "@melolist/db";

// Build a per-artist list using the GIN index, even for uncached groups.
export function artistCredits(artistMbid: string | null) {
    const groups = sql`SELECT group_mbid FROM catalog_album_credit
        WHERE artists @> ARRAY[${artistMbid}::uuid]`;
    return {
        includes: (group: ReturnType<typeof sql>) =>
            sql`${group} = ANY(ARRAY(${groups}))`,
        secondary: (group: ReturnType<typeof sql>) =>
            sql<boolean>`(${group} IN (${groups}
                AND (presenter=${artistMbid} OR ${artistMbid}=ANY(producer_only)))) IS TRUE`,
    };
}

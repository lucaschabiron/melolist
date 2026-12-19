import { db, sql } from "@melolist/db";
import { snapshotPicks } from "../catalog/hybrid";

import {
    learnedPreferences,
    listenerScores,
    type Reason,
} from "./recommendation-feedback";

type Candidate = {
    mbid: string;
    artistId: string;
    title: string;
    artist: string;
    image: string | null;
    year: number | null;
    familiar: boolean;
    reason: Reason;
    genre: string | null;
};

// Familiarity and preference are independent. Owning an album, archiving it
// or saving it for later doesn't imply a positive rating. Pins can exist
// without a library item. Keep the influence of repeat plays bounded.
function taste(viewer: string) {
    return sql`
    pins AS (SELECT unnest(pinned_album_ids) AS id FROM user_profile WHERE "userId"=${viewer}),
    library AS (
        SELECT release_group_id AS id, rating, favorite, archived
        FROM user_library_item WHERE user_id=${viewer}
        AND (heard OR wanted OR archived OR owned OR favorite OR rating IS NOT NULL)
    ), plays AS (
        SELECT release_group_id AS id, count(*) AS n FROM diary_entry
        WHERE user_id=${viewer} GROUP BY release_group_id
    ), seeds AS (
        SELECT g.id, g.artist_id,
            CASE WHEN l.archived THEN 0
                 WHEN p.id IS NOT NULL THEN 4
                 WHEN l.favorite THEN 3
                 WHEN l.rating < 50 THEN -2
                 WHEN l.rating < 70 THEN 0
                 ELSE coalesce((l.rating-60)/15.0,0) +
                    CASE WHEN d.n >= 2 THEN 0.75 ELSE 0 END END AS weight
        FROM library l FULL JOIN pins p USING(id) FULL JOIN plays d USING(id)
        JOIN release_group g ON g.id=coalesce(l.id,p.id,d.id)
        WHERE g.removed_at IS NULL AND g.merged_into_id IS NULL
    ), interests AS (
        SELECT artist_id, least(4,sum(weight)) AS affinity FROM (
            SELECT artist_id,weight FROM seeds
            UNION ALL SELECT artist_id,4 FROM favorite_artist WHERE user_id=${viewer}
        ) signals GROUP BY artist_id
    )`;
}

// Keep the best-ranked records from both pools. With enough material each
// four-card page has at least two distinct artists new to the listener.
export function mixPicks(candidates: Candidate[]) {
    const ids = new Set<string>();
    const artists = new Set<string>();
    const picks: Candidate[] = [];
    while (picks.length < 12) {
        const page = picks.slice(Math.floor(picks.length / 4) * 4);
        const reserve = page.filter((p) => p.familiar).length >= 2;
        const remaining = candidates.filter((p) => !ids.has(p.mbid));
        const distinct = remaining.filter((p) => !artists.has(p.artistId));
        const discoveries = distinct.filter((p) => !p.familiar);
        const pool = reserve && discoveries.length ? discoveries : distinct;
        // Prefer a second matching genre over four near-identical picks.
        // Never replace a match with an unrelated album for variety alone.
        const first = pool[0] ?? remaining[0];
        const next =
            first?.genre && page.some((r) => r.genre === first.genre)
                ? (pool
                      .slice(1, 5)
                      .find(
                          (p) =>
                              p.genre && !page.some((r) => r.genre === p.genre),
                      ) ?? first)
                : first;
        if (!next) break;
        picks.push(next);
        artists.add(next.artistId);
        ids.add(next.mbid);
    }
    return picks;
}

export async function recommendations(viewer: string) {
    const profile = taste(viewer);
    // Saturate repeated evidence and share each record's weight across its
    // tags. Audience and freshness also work for listeners without a library.
    const { rows } = await db.execute<Candidate>(sql`
        WITH ${profile}, peers AS (${listenerScores(viewer)}),
        preferences AS (${learnedPreferences(viewer)}), genres AS (
            SELECT tag, sum(greatest(-1,weight) / sqrt(cardinality(d.genres))) / sqrt(count(*)) AS strength
            FROM seeds s JOIN catalog_album_metadata d ON d.album_id=s.id
            CROSS JOIN LATERAL unnest(d.genres) tag
            WHERE s.weight <> 0 GROUP BY tag
        ), matches AS (
            SELECT d.album_id, (array_agg(tag ORDER BY strength DESC,tag))[1] AS genre,
                sum(strength) AS total
            FROM catalog_album_metadata d CROSS JOIN LATERAL unnest(d.genres) tag
            JOIN genres USING(tag)
            WHERE EXISTS(SELECT 1 FROM seeds WHERE weight<>0)
            GROUP BY d.album_id
        ), scored AS (
            SELECT g.id AS mbid,g.artist_id AS "artistId",
                i.artist_id IS NOT NULL AS familiar,
                CASE WHEN i.affinity > 0 THEN 'artist'
                     WHEN peers.boost > 0 THEN 'listeners'
                     WHEN m.total > 0 THEN 'genre'
                     WHEN n.release_group_id IS NOT NULL THEN 'recent'
                     ELSE 'explore' END AS reason,
                CASE WHEN m.total > 0 THEN m.genre END AS genre,
                coalesce(i.affinity,0) + coalesce(peers.boost,0) + 3*tanh(coalesce(m.total,0)/3)
                    + least(1.0,coalesce(a.score,0)/16)
                    + CASE WHEN n.release_group_id IS NOT NULL THEN 0.6 ELSE 0 END
                    + CASE WHEN g.cover_art_url IS NOT NULL THEN 0.8 ELSE 0 END
                    -- Keep close calls stable across refreshes and rotate them daily.
                    + 0.45 * hashtextextended(g.id::text, current_date-date '2000-01-01')::float / 9.223372036854776e18 AS score
            FROM release_group g JOIN artist ar ON ar.id=g.artist_id
            LEFT JOIN interests i ON i.artist_id=g.artist_id
            LEFT JOIN peers ON peers.id=g.id
            LEFT JOIN matches m ON m.album_id=g.id
            LEFT JOIN catalog_audience a ON a.kind='album' AND a.mbid=g.musicbrainz_id
            LEFT JOIN catalog_new_release n ON n.release_group_id=g.id AND g.first_release_date>=current_date-27
            WHERE g.removed_at IS NULL AND g.merged_into_id IS NULL
                AND ar.removed_at IS NULL AND ar.merged_into_id IS NULL
                AND g.release_type='album' AND (g.secondary_types IS NULL OR g.secondary_types='{}')
                AND (g.first_release_date IS NULL OR g.first_release_date<=current_date)
                AND g.releases_status IS DISTINCT FROM 'seeding'
                AND NOT EXISTS(SELECT 1 FROM seeds WHERE id=g.id)
                AND NOT EXISTS(SELECT 1 FROM recommendation_feedback f
                    WHERE f.user_id=${viewer} AND f.album_id=g.id AND f.hidden_at IS NOT NULL)
                AND (i.affinity IS NULL OR i.affinity>=0)
        ), adjusted AS (
            SELECT scored.*,score+coalesce(adjustment,0) AS relevance
            FROM scored LEFT JOIN preferences USING(reason)
        ), ranked AS (
            SELECT *,row_number() OVER (PARTITION BY "artistId" ORDER BY relevance DESC,mbid) AS pos FROM adjusted
        ), shortlist AS (
            SELECT *,row_number() OVER (PARTITION BY familiar ORDER BY pos,relevance DESC,mbid) AS slot FROM ranked
        )
        SELECT mbid,g.title,g.primary_artist_credit AS artist,"artistId",g.cover_art_url AS image,
            extract(year from g.first_release_date)::int AS year,familiar,reason,genre
        FROM shortlist JOIN release_group g ON g.id=mbid WHERE slot<=48 ORDER BY relevance DESC,mbid`);
    const distinct = new Set(
        rows.filter((r) => !r.familiar).map((r) => r.artistId),
    );
    if (distinct.size >= 12 && rows.some((r) => r.reason === "artist"))
        return mixPicks(rows);
    const extra = await snapshotPicks(
        sql`WITH ${profile} SELECT * FROM interests`,
        distinct.size < 12,
    );
    if (!extra.length) return mixPicks(rows);
    return mixPicks([
        ...rows.filter((r) => r.reason !== "recent" && r.reason !== "explore"),
        ...extra.filter((r) => r.familiar),
        ...rows.filter((r) => r.reason === "recent" || r.reason === "explore"),
        ...extra.filter((r) => !r.familiar),
    ]);
}

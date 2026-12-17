import { db, sql } from "@melolist/db";
import {
    visibleActivity,
    visibleComments,
    reactionFields,
    type Reactions,
} from "./interactions";
import { discoverable } from "./social";

type Scope = "following" | "community" | "mine";
const pageSize = 12;
const eligible = sql`g.musicbrainz_id IS NOT NULL AND g.removed_at IS NULL AND g.merged_into_id IS NULL`;
const album = sql`g.musicbrainz_id AS mbid,g.title,g.primary_artist_credit AS artist,
    g.cover_art_url AS image,extract(year from g.first_release_date)::int AS year`;
type Album = {
    mbid: string;
    title: string;
    artist: string;
    image: string | null;
    year: number | null;
};
type Event = Album &
    Reactions & {
        id: string;
        handle: string;
        avatar: string | null;
        at: string;
        kind: "reviewed" | "rated" | "loved" | "listened" | "revisited";
        rating: number | null;
        body: string | null;
        artistId: string | null;
    };

export function parseCursor(value: string) {
    const match = value.match(
        /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)_([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/,
    );
    if (!match) return null;
    const at = match[1]!;
    if (
        at.startsWith("0000") ||
        !Number.isFinite(Date.parse(at)) ||
        new Date(at).toISOString().slice(0, 23) !== at.slice(0, 23)
    )
        return null;
    return { at, id: match[2]! };
}

type Cursor = NonNullable<ReturnType<typeof parseCursor>>;

async function activity(
    viewer: string,
    scope: Scope,
    reviews: boolean,
    before?: Cursor,
) {
    // For a given record and listener, one story per UTC day. Keep a review
    // over a quick rating and a rating over a status written in the same save.
    // Apply the cursor after grouping so repeated saves cannot straddle pages.
    const audience =
        scope === "mine"
            ? sql`u.id=${viewer}`
            : scope === "following"
              ? sql`u.email_verified AND u.username IS NOT NULL AND EXISTS (
            SELECT 1 FROM user_follow f WHERE f.follower_id=${viewer}
            AND f.following_id=u.id AND NOT f.pending)`
              : discoverable;
    const { rows } = await db.execute<Event>(sql`
        WITH stories AS (
            SELECT row_number() over (
                PARTITION BY a.user_id,a.release_group_id,(a.created_at AT TIME ZONE 'UTC')::date
                ORDER BY CASE a.type WHEN 'reviewed' THEN 0 WHEN 'rated' THEN 1 WHEN 'loved' THEN 2 ELSE 3 END,
                         a.created_at DESC,a.id DESC
            ) AS position,
                a.id,a.user_id,a.release_group_id,a.review_id,a.created_at,a.type,a.rating
            FROM user_activity a
            JOIN "user" u ON u.id=a.user_id
            LEFT JOIN user_profile p ON p."userId"=u.id
            WHERE ${scope === "mine" ? sql`` : sql`u.id<>${viewer} AND`} ${audience} AND ${visibleActivity(reviews)}
        )
        SELECT s.id,u.username AS handle,u.image AS avatar,
            to_char(s.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at,
            s.type AS kind,coalesce(r.rating,s.rating)/10.0::float AS rating,
            r.body,ar.musicbrainz_id AS "artistId",${album},${reactionFields(viewer)}
        FROM stories s JOIN "user" u ON u.id=s.user_id
        JOIN release_group g ON g.id=s.release_group_id
        JOIN artist ar ON ar.id=g.artist_id
        LEFT JOIN user_review r ON r.id=s.review_id AND r.user_id=s.user_id AND r.release_group_id=g.id
        WHERE ${eligible} AND (s.type<>'reviewed' OR r.id IS NOT NULL)
        -- A later save must not make an existing conversation disappear.
        AND (s.position=1 OR EXISTS(SELECT 1 FROM activity_like l WHERE l.activity_id=s.id)
             OR EXISTS(SELECT 1 ${visibleComments(viewer)}))
        ${before ? sql`AND (s.created_at,s.id)<(${before.at}::timestamptz,${before.id}::uuid)` : sql``}
        ORDER BY s.created_at DESC,s.id DESC LIMIT ${pageSize + 1}`);
    const items = rows.slice(0, pageSize);
    const last = items.at(-1);
    return {
        scope,
        items,
        next: rows.length > pageSize && last ? last.at + "_" + last.id : null,
    };
}

export async function feed(
    viewer: string,
    scope: Scope | "auto",
    reviews = false,
    before?: Cursor,
) {
    if (scope !== "auto") return activity(viewer, scope, reviews, before);
    const following = await activity(viewer, "following", reviews);
    return following.items.length
        ? following
        : activity(viewer, "community", reviews);
}

async function popular() {
    // Rank by distinct public listeners, never by the number of saves.
    const { rows } = await db.execute<Album & { listeners: number }>(sql`
        SELECT ${album},s.listeners
        FROM (
            SELECT a.release_group_id,count(DISTINCT a.user_id)::int AS listeners,max(a.created_at) AS recent
            FROM user_activity a JOIN "user" u ON u.id=a.user_id LEFT JOIN user_profile p ON p."userId"=u.id
            WHERE ${discoverable} AND a.created_at>=now()-interval '30 days'
            AND (a.type IN ('rated','listened','loved','revisited') OR (a.type='reviewed' AND a.review_id IS NOT NULL))
            GROUP BY a.release_group_id
        ) s JOIN release_group g ON g.id=s.release_group_id
        WHERE ${eligible} AND g.release_type='album'
        ORDER BY s.listeners DESC,s.recent DESC,g.id LIMIT 12`);
    return rows;
}

async function suggestions(viewer: string) {
    const { rows } = await db.execute<{
        handle: string;
        avatar: string | null;
        shared: number;
    }>(sql`
        SELECT u.username AS handle,u.image AS avatar,count(mine.id)::int AS shared
        FROM "user" u LEFT JOIN user_profile p ON p."userId"=u.id
        JOIN user_library_item l ON l.user_id=u.id
        LEFT JOIN user_library_item mine ON mine.user_id=${viewer} AND mine.release_group_id=l.release_group_id
            AND NOT mine.archived AND mine.rating IS NOT NULL AND l.rating IS NOT NULL
        WHERE ${discoverable} AND NOT l.archived AND (l.heard OR l.favorite) AND u.id<>${viewer}
        AND NOT EXISTS(SELECT 1 FROM user_follow f WHERE f.follower_id=${viewer} AND f.following_id=u.id)
        GROUP BY u.id ORDER BY shared DESC,max(l.updated_at) DESC,u.id LIMIT 4`);
    return rows;
}

type Pick = Album & { familiar: boolean };

export function mixPicks(candidates: Pick[]) {
    const ids = new Set<string>();
    const artists = new Set<string>();
    const picks: Pick[] = [];
    for (const requireNewArtist of [true, false]) {
        for (const candidate of candidates) {
            if (
                ids.has(candidate.mbid) ||
                (requireNewArtist && artists.has(candidate.artist))
            )
                continue;
            picks.push(candidate);
            ids.add(candidate.mbid);
            artists.add(candidate.artist);
            if (picks.length === 12) return picks;
        }
    }
    return picks;
}

async function recommendations(viewer: string) {
    const {
        rows: [state],
    } = await db.execute<{ pages: number }>(
        sql`SELECT relpages AS pages FROM pg_class WHERE oid=to_regclass('mb_catalog.album')`,
    );
    const favorites = sql`
        SELECT picks.artist_id,ar.musicbrainz_id AS artist_mbid FROM (
 SELECT g.artist_id,0 AS priority,l.updated_at AS updated FROM user_library_item l JOIN release_group g ON g.id=l.release_group_id
 WHERE l.user_id=${viewer} AND NOT l.archived AND (l.favorite OR l.rating>=70)
 UNION ALL SELECT f.artist_id,1,NULL FROM favorite_artist f WHERE f.user_id=${viewer}
 ) picks JOIN artist ar ON ar.id=picks.artist_id
 GROUP BY picks.artist_id,ar.musicbrainz_id
 ORDER BY max(priority) DESC,count(*) DESC,max(updated) DESC,picks.artist_id LIMIT 8`;
    if (!state) {
        const { rows } =
            await db.execute<Pick>(sql`WITH favorites AS (${favorites})
            SELECT ${album}, f.artist_id IS NOT NULL AS familiar
            FROM release_group g LEFT JOIN favorites f ON f.artist_id=g.artist_id
            WHERE ${eligible} AND g.release_type='album' AND coalesce(cardinality(g.secondary_types),0)=0
            AND NOT EXISTS(SELECT 1 FROM user_library_item l WHERE l.user_id=${viewer} AND l.release_group_id=g.id AND (l.heard OR l.wanted OR l.archived OR l.owned OR l.favorite))
            ORDER BY familiar DESC,g.cover_art_url IS NOT NULL DESC,g.id LIMIT 48`);
        return mixPicks(rows);
    }
    // Sample a few hundred pages daily instead of sorting the entire MB dump.
    // The per-artist selections use the snapshot's discography index.
    const percent = state.pages > 0 ? Math.min(100, 40000 / state.pages) : 0.4;
    const day = Math.floor(Date.now() / 86400000);
    const studio = sql`m.kind='album' AND coalesce(cardinality(m.secondary),0)=0 AND m.issued<=current_date`;
    const { rows } = await db.execute<Pick>(sql`
        WITH favorites AS (${favorites}), candidates AS (
            SELECT x.*,true AS familiar FROM favorites f CROSS JOIN LATERAL (
                SELECT m.* FROM mb_catalog.album m WHERE m.artist_mbid=f.artist_mbid AND ${studio}
                ORDER BY m.editions DESC,m.mbid LIMIT 16
            ) x
            UNION ALL
            (SELECT m.*,false AS familiar FROM mb_catalog.album m TABLESAMPLE SYSTEM (${percent}) REPEATABLE (${day})
             WHERE ${studio} AND m.editions>=5 ORDER BY m.editions DESC,m.mbid LIMIT 100)
        )
        SELECT c.mbid,c.title,coalesce(c.credit,a.name) AS artist,g.cover_art_url AS image,
            extract(year from c.issued)::int AS year,c.familiar
        FROM candidates c JOIN mb_catalog.artist a ON a.mbid=c.artist_mbid
        LEFT JOIN release_group g ON g.musicbrainz_id=c.mbid
        WHERE g.removed_at IS NULL AND g.merged_into_id IS NULL
          AND NOT EXISTS(SELECT 1 FROM user_library_item l WHERE l.user_id=${viewer} AND l.release_group_id=g.id AND (l.heard OR l.wanted OR l.archived OR l.owned OR l.favorite))
        ORDER BY c.familiar DESC,c.editions DESC,c.mbid`);
    return mixPicks(rows);
}

export async function discover(viewer: string) {
    const [picks, charts, people] = await Promise.all([
        recommendations(viewer),
        popular(),
        suggestions(viewer),
    ]);
    return { picks, charts, people };
}

export type HomeFeed = Awaited<ReturnType<typeof feed>>;
export type HomeDiscovery = Awaited<ReturnType<typeof discover>>;

import { Elysia, t } from "elysia";
import { db, sql } from "@melolist/db";
import { coverArtUrl } from "@melolist/musicbrainz";
import { albumScores, discoverable } from "../user/social";
import { localArtist, localAlbum, resolveRecording } from "./identity";
import { hasCatalog } from "./hybrid";
import { discography } from "./discography";
import { chartAlbum } from "./songs";
import { streamingLinks } from "./streaming";
import { searchCatalog } from "./search";

const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const live = sql`g.removed_at IS NULL AND g.merged_into_id IS NULL AND a.removed_at IS NULL AND a.merged_into_id IS NULL`;
const person = sql`JOIN "user" u ON u.id=x.user_id LEFT JOIN user_profile p ON p."userId"=u.id`;
const music = sql`release_group g JOIN artist a ON a.id=g.artist_id`;
const album = sql`g.id,g.title,g.primary_artist_credit artist,a.id AS "artistId",g.cover_art_url image,
    g.first_release_date::text AS date, g.release_type::text AS kind`;
const recordings = sql`release_track t JOIN release_medium m ON m.id=t.medium_id
    JOIN release r ON r.id=m.release_id JOIN release_group g ON g.id=r.release_group_id JOIN artist a ON a.id=g.artist_id`;
const edition = sql`r.removed_at IS NULL AND r.merged_into_id IS NULL AND ${live}`;
const rows = async (q: ReturnType<typeof sql>) => (await db.execute(q)).rows;
const first = async (q: ReturnType<typeof sql>) => (await rows(q))[0];
const reviewSource = sql`user_review x ${person} JOIN release_group g ON g.id=x.release_group_id JOIN artist a ON a.id=g.artist_id
    LEFT JOIN user_library_item item ON item.user_id=u.id AND item.release_group_id=g.id`;
const visibleReview = sql`${discoverable} AND ${live} AND item.archived IS NOT TRUE AND btrim(x.body)<>''`;
const published = sql`${discoverable} AND x.published AND EXISTS (SELECT 1 FROM music_list_item i JOIN release_group g ON g.id=i.release_group_id
    JOIN artist a ON a.id=g.artist_id WHERE i.list_id=x.id AND ${live})`;

function reviews(where = sql`true`, full = false, limit = 16) {
    return rows(sql`SELECT x.id AS "reviewId",u.username handle,${album},x.rating/10.0::float AS rating,
        ${full ? sql`x.body` : sql`left(x.body,350)`} AS body,x.created_at::date::text AS posted FROM ${reviewSource}
        WHERE ${visibleReview} AND ${where} ORDER BY x.created_at DESC,x.id LIMIT ${limit}`);
}
function lists(where = sql`true`) {
    return rows(sql`SELECT x.id,x.name,u.username handle,(SELECT count(*)::int FROM music_list_item i WHERE i.list_id=x.id) AS count
        FROM music_list x ${person} WHERE ${published} AND ${where} ORDER BY x.created_at DESC,x.id LIMIT 24`);
}
const main = sql`g.release_type='album' AND coalesce(cardinality(g.secondary_types),0)=0`;
async function charts(
    year?: number,
    decade?: number,
    genre?: string,
    limit = 100,
) {
    const from = year ?? decade;
    return rows(sql`WITH ratings AS (
        SELECT x.release_group_id,round(avg(x.rating)/10,1)::float rating,
            count(DISTINCT x.user_id)::int votes,max(x.updated_at) latest
        FROM user_library_item x ${person}
        WHERE ${discoverable} AND NOT x.archived AND x.heard AND x.rating IS NOT NULL GROUP BY x.release_group_id
    ), selection AS (
        SELECT ${album},v.rating,v.votes,v.latest,
            count(*) FILTER (WHERE v.votes>=5) OVER () >= 10 AS supported
        FROM ${music} JOIN ratings v ON v.release_group_id=g.id
        WHERE ${live} AND ${main}
        ${from ? sql`AND g.first_release_date>=make_date(${from},1,1) AND g.first_release_date<make_date(${from + (year ? 1 : 10)},1,1)` : sql``}
        ${genre ? sql`AND EXISTS (SELECT 1 FROM catalog_album_metadata d WHERE d.album_id=g.id AND ${genre}=ANY(d.genres))` : sql``}
    )
    SELECT id,title,artist,"artistId",image,date,kind,rating,votes,
        CASE WHEN supported THEN (rank() OVER (ORDER BY rating DESC))::int END AS rank
    FROM selection WHERE NOT supported OR votes>=5
    ORDER BY rank, CASE WHEN NOT supported THEN latest END DESC, title, id LIMIT ${limit}`);
}
// Keep the last successful selections during provider outages. A release
// expires after four weeks even if the worker has been offline throughout.
function recent(limit = 48) {
    return rows(sql`WITH picks AS (
        SELECT DISTINCT ON (g.artist_id) ${album},
            n.artist_listeners * power(0.5, (CURRENT_DATE - g.first_release_date) / 3.0) AS score
        FROM ${music} JOIN catalog_new_release n ON n.release_group_id=g.id
        WHERE ${live} AND ${main} AND g.first_release_date BETWEEN CURRENT_DATE-27 AND CURRENT_DATE
            AND g.cover_art_url IS NOT NULL
        ORDER BY g.artist_id, g.first_release_date DESC, score DESC, g.id
    ) SELECT id,title,artist,"artistId",image,date,kind FROM picks
        ORDER BY score DESC, date DESC, id LIMIT ${limit}`);
}
async function filters(forMap = false) {
    const rated = sql`FROM ${music} JOIN user_library_item x ON x.release_group_id=g.id ${person}
        WHERE ${live} AND ${main} AND ${discoverable} AND NOT x.archived AND x.heard AND x.rating IS NOT NULL`;
    const [years, genres] = await Promise.all([
        rows(
            sql`SELECT extract(year FROM g.first_release_date)::int AS year,count(DISTINCT g.id)::int AS amount ${rated} AND g.first_release_date IS NOT NULL GROUP BY 1 ORDER BY year DESC`,
        ),
        rows(
            sql`WITH rated AS (SELECT DISTINCT g.id,g.artist_id ${rated}),
            selections AS (
                SELECT genre,array_agg(r.id ORDER BY r.id) ids,sum(ord) AS weight
                FROM rated r JOIN catalog_album_metadata d ON d.album_id=r.id
                CROSS JOIN LATERAL unnest(d.genres) WITH ORDINALITY AS tags(genre,ord)
                GROUP BY genre HAVING count(*)>=5 AND count(DISTINCT r.artist_id)>=3
            )
            SELECT genre FROM (SELECT DISTINCT ON(ids) genre FROM selections ORDER BY ids,weight,genre) unique_sets ORDER BY genre`,
        ),
    ]);
    // Keep sparse years browsable. A decade can qualify for indexing even
    // when none of the individual years has enough public ratings.
    const counts = new Map<number, number>();
    for (const row of years) {
        const decade = Math.floor(Number(row.year) / 10) * 10;
        counts.set(decade, (counts.get(decade) ?? 0) + Number(row.amount));
    }
    return {
        years: years
            .filter((v) => !forMap || Number(v.amount) >= 5)
            .map((v) => v.year),
        ...(forMap
            ? {
                  chartDecades: [...counts]
                      .filter(([, n]) => n >= 5)
                      .map(([d]) => d),
              }
            : {}),
        genres: genres.map((v) => v.genre),
    };
}

async function artistPage(id: string, page: number) {
    const local = await localArtist(id);
    if (local?.removedAt || local?.mergedIntoId) return null;
    const external = local ? local.musicbrainzId : id;
    const snapshot = external && (await hasCatalog());
    const artist = local
        ? {
              id: local.id,
              name: local.name,
              image: local.imageUrl,
              bio: local.bio,
              country: local.country,
              genres: local.profile?.genres,
              article: local.profile?.article,
              photo: local.profile?.photo,
              year: local.foundedYear,
              detail: local.disambiguation,
          }
        : snapshot
          ? await first(
                sql`SELECT mbid id,name,country,comment detail,founded AS year FROM mb_catalog.artist WHERE mbid=${id}`,
            )
          : null;
    if (!artist) return null;
    const albums = await rows(
        sql`SELECT ${album},g.musicbrainz_id external,g.secondary_types secondary FROM ${music} WHERE ${live} AND a.id=${artist.id} ORDER BY g.first_release_date,g.id LIMIT 800`,
    );
    if (snapshot) {
        const byExternal = new Map(albums.map((r) => [r.external, r]));
        const extra =
            await rows(sql`SELECT s.mbid id,s.title,s.kind,s.secondary,s.issued::text date,s.editions,coalesce(s.credit,${artist.name}::text) artist
            FROM mb_catalog.album s LEFT JOIN release_group g ON g.musicbrainz_id=s.mbid
            WHERE s.artist_mbid=${external} AND g.removed_at IS NULL AND g.merged_into_id IS NULL
            ORDER BY (s.kind='album') DESC,s.editions DESC,s.mbid LIMIT 800`);
        for (const row of extra) {
            const cached = byExternal.get(row.id);
            if (cached) cached.editions = row.editions;
            else
                albums.push({
                    ...row,
                    image: coverArtUrl(String(row.id)),
                    artistId: artist.id,
                });
        }
    }
    const sorted = discography(
        albums.map((r) => ({
            id: String(r.id),
            title: String(r.title),
            artist: r.artist,
            image: r.image,
            releaseType: String(r.kind),
            firstReleaseDate: r.date as string | null,
            secondaryTypes: r.secondary as string[] | null,
            editions: r.editions as number | undefined,
            date: r.date,
            kind: r.kind,
        })),
        false,
    );
    const primary = sorted.filter((r) => r.isMainAlbum);
    const other = sorted.filter((r) => !r.isMainAlbum);
    const perPage = 36;
    const otherPages = Math.ceil(other.length / perPage);
    if (page > otherPages) return null;
    const otherPage = page || (!primary.length && other.length ? 1 : 0);
    return {
        artist,
        albums: primary,
        otherCount: other.length,
        otherPage,
        otherPages,
        other: otherPage
            ? other.slice((otherPage - 1) * perPage, otherPage * perPage)
            : [],
        reviews: await reviews(sql`a.id=${artist.id}`),
    };
}

async function albumPage(id: string) {
    const local = await localAlbum(id);
    if (local?.removedAt || local?.mergedIntoId) return null;
    if (!local) {
        if (!(await hasCatalog())) return null;
        const row =
            await first(sql`SELECT s.mbid id,s.title,coalesce(s.credit,b.name) artist,coalesce(a.id,b.mbid) AS "artistId",s.issued::text date,s.kind
            FROM mb_catalog.album s JOIN mb_catalog.artist b ON b.mbid=s.artist_mbid LEFT JOIN artist a ON a.musicbrainz_id=b.mbid
            WHERE s.mbid=${id} AND a.removed_at IS NULL AND a.merged_into_id IS NULL`);
        if (!row) return null;
        const related =
            await rows(sql`SELECT coalesce(g.id,s.mbid) id,s.mbid external,s.title,coalesce(s.credit,b.name) artist,s.issued::text date,s.kind,g.cover_art_url image
            FROM mb_catalog.album s JOIN mb_catalog.artist b ON b.mbid=s.artist_mbid
            LEFT JOIN release_group g ON g.musicbrainz_id=s.mbid
            WHERE s.artist_mbid=(SELECT artist_mbid FROM mb_catalog.album WHERE mbid=${id}) AND s.kind='album' AND s.mbid<>${id}
            AND g.merged_into_id IS NULL AND g.removed_at IS NULL
            ORDER BY s.editions DESC,s.mbid LIMIT 6`);
        return {
            snapshotOnly: true,
            album: { ...row, image: coverArtUrl(id) },
            albums: related.map(({ external, ...r }) => ({
                ...r,
                image: r.image ?? coverArtUrl(String(external)),
            })),
            tracks: [],
            reviews: [],
        };
    }
    const [detail, tracks, related, comments, scores] = await Promise.all([
        first(
            sql`SELECT ${album},d.genres FROM ${music} LEFT JOIN catalog_album_metadata d ON d.album_id=g.id WHERE ${live} AND g.id=${local.id}`,
        ),
        rows(sql`WITH choice AS (SELECT r.id FROM ${recordings} WHERE ${edition} AND g.id=${local.id} AND t.recording_id IS NOT NULL
        GROUP BY r.id ORDER BY (r.status='official') DESC NULLS LAST,r.release_date,r.id LIMIT 1)
        SELECT t.recording_id id,t.title,t.length_ms AS ms FROM release_track t JOIN release_medium m ON m.id=t.medium_id
        WHERE m.release_id=(SELECT id FROM choice) AND t.recording_id IS NOT NULL ORDER BY m.position,t.position LIMIT 500`),
        rows(sql`SELECT ${album} FROM ${music} WHERE ${live} AND g.id<>${local.id}
        AND (a.id=${local.artistId} OR EXISTS(SELECT 1 FROM catalog_album_metadata own JOIN catalog_album_metadata rel ON rel.album_id=g.id WHERE own.album_id=${local.id} AND own.genres && rel.genres))
        AND ${main} ORDER BY (a.id=${local.artistId}) DESC,abs(g.first_release_date-${local.firstReleaseDate}::date),g.id LIMIT 6`),
        reviews(sql`g.id=${local.id}`),
        albumScores(local.id),
    ]);
    if (!detail) return null;
    return {
        album: { ...detail, rating: scores.average, votes: scores.count },
        albums: related,
        tracks,
        reviews: comments,
    };
}

async function trackPage(id: string) {
    const r = await resolveRecording(id);
    if (!r) return null;
    const albums = await rows(
        sql`SELECT DISTINCT ${album} FROM ${recordings} WHERE ${edition} AND t.recording_id=${r.id} ORDER BY date,id LIMIT 60`,
    );
    const preview = albums.length ? undefined : await chartAlbum(r.id);
    if (preview) albums.push(preview);
    return albums.length
        ? {
              track: {
                  id: r.id,
                  title: r.title ?? preview?.song,
                  ms: r.lengthMs,
              },
              albums,
          }
        : null;
}

export async function publicPage(kind: string, key: string, page = 0) {
    if (kind === "discover") {
        if (key) {
            if (key.length < 2 || key.length > 100) return null;
            const [data, people] = await Promise.all([
                searchCatalog(key, false),
                rows(sql`SELECT u.username handle FROM "user" u LEFT JOIN user_profile p ON u.id=p."userId"
                WHERE ${discoverable} AND starts_with(u.username,${key.replace(/^@/, "").toLowerCase()}) ORDER BY length(u.username),u.username LIMIT 10`),
            ]);
            return {
                people,
                songs: data.songs,
                topResults: data.topResults,
                releasesFirst: data.releasesFirst,
                artists: data.artists.map((a) => ({
                    id: a.id ?? a.mbid,
                    name: a.name,
                    image: a.imageUrl,
                    country: a.country,
                    detail: a.disambiguation,
                })),
                albums: data.releaseGroups.map((r) => ({
                    id: r.id ?? r.mbid,
                    title: r.title,
                    artist: r.artistCredit,
                    image: r.coverArtUrl,
                    date: r.firstReleaseDate,
                    kind: r.releaseType,
                })),
            };
        }
        const [artists, albums, latest, comments] = await Promise.all([
            rows(sql`SELECT a.id,a.name,a.country,a.image_url image FROM ${music} WHERE ${live} AND ${main}
            GROUP BY a.id ORDER BY (a.image_url IS NOT NULL) DESC,count(*) DESC,a.name LIMIT 10`),
            charts(undefined, undefined, undefined, 12),
            recent(6),
            reviews(undefined, false, 4),
        ]);
        return { artists, albums, recent: latest, reviews: comments };
    }
    if (kind === "new-releases") return { albums: await recent() };
    if (kind === "community") {
        const [comments, shared] = await Promise.all([reviews(), lists()]);
        return { reviews: comments, lists: shared };
    }
    if (kind === "charts") {
        if (!key) {
            const [f, albums] = await Promise.all([filters(), charts()]);
            return { ...f, albums };
        }
        const f = await filters();
        const [type, ...parts] = key.split("/");
        const value = parts.join("/");

        if (!value) return null;
        if (
            type === "year" &&
            /^\d{4}$/.test(value) &&
            f.years.includes(Number(value))
        )
            return { ...f, albums: await charts(+value) };
        if (
            type === "decade" &&
            /^\d{3}0$/.test(value) &&
            f.years.some((y) => Math.floor(Number(y) / 10) * 10 === +value)
        )
            return { ...f, albums: await charts(undefined, +value) };
        if (type === "genre" && f.genres.includes(value))
            return { ...f, albums: await charts(undefined, undefined, value) };
        return null;
    }
    if (kind === "listener") {
        if (!/^[a-z0-9._]{2,30}$/.test(key)) return null;
        const member = sql`FROM "user" u LEFT JOIN user_profile p ON p."userId"=u.id WHERE ${discoverable} AND u.username=${key}`;
        const profile = await first(
            sql`SELECT u.username handle,p.bio ${member}`,
        );
        if (!profile) return null;
        const albums =
            await rows(sql`WITH pins AS (SELECT p.pin_captions AS captions, unnest(p.pinned_album_ids) AS id,generate_subscripts(p.pinned_album_ids,1) AS pos ${member})
            SELECT ${album}, pins.captions->>g.id::text AS caption FROM ${music} JOIN pins ON pins.id=g.id WHERE ${live} ORDER BY pins.pos LIMIT 4`);
        return {
            profile,
            albums,
            reviews: await reviews(sql`u.username=${key}`),
            lists: await lists(sql`u.username=${key}`),
        };
    }
    if (!uuid.test(key)) return null;
    if (kind === "artist") return artistPage(key, page);
    if (kind === "album") return albumPage(key);
    if (kind === "track") return trackPage(key);
    if (kind === "review") {
        const [review] = await reviews(sql`x.id=${key}`, true);
        return review ? { review } : null;
    }
    if (kind === "list") {
        const [list] = await lists(sql`x.id=${key}`);
        if (!list) return null;
        const albums = await rows(sql`SELECT ${album},
            CASE WHEN lag(i.position) OVER (ORDER BY i.position NULLS LAST,i.added DESC,g.id) = i.position-1
                THEN i.transition END AS transition
            FROM music_list x ${person} JOIN music_list_item i ON i.list_id=x.id
            JOIN release_group g ON g.id=i.release_group_id JOIN artist a ON a.id=g.artist_id
            WHERE ${published} AND ${live} AND x.id=${key} ORDER BY i.position NULLS LAST,i.added DESC,g.id`);
        return { list, albums };
    }
    return null;
}

// Sitemaps only include enriched records and visible community content.
// The raw multi-million-row source snapshot is never enumerated by a crawler.
const sources = {
    artist: sql`SELECT a.id,a.name AS label,a.name AS display FROM artist a WHERE a.removed_at IS NULL AND a.merged_into_id IS NULL AND (length(a.bio)>50 OR EXISTS(SELECT 1 FROM release_group g WHERE g.artist_id=a.id AND ${live}))`,
    album: sql`SELECT g.id,concat(g.primary_artist_credit,' ',g.title) label,g.title AS display FROM ${music} WHERE ${live} AND (g.first_release_date IS NOT NULL OR g.cover_art_url IS NOT NULL OR EXISTS (SELECT 1 FROM release r WHERE r.release_group_id=g.id AND r.removed_at IS NULL))`,
    track: sql`SELECT DISTINCT b.id,b.title label,b.title AS display FROM ${recordings} JOIN recording b ON b.id=t.recording_id WHERE ${edition}`,
    review: sql`SELECT x.id,concat(g.title,' by ',u.username) label FROM ${reviewSource} WHERE ${visibleReview}`,
    list: sql`SELECT x.id,x.name label FROM music_list x ${person} WHERE ${published}`,
    listener: sql`SELECT u.username id,u.username label FROM "user" u CROSS JOIN LATERAL (SELECT u.id) owner LEFT JOIN user_profile p ON p."userId"=u.id WHERE ${discoverable}
        AND (coalesce(length(p.bio),0)>0 OR EXISTS(SELECT 1 FROM ${music} WHERE ${live} AND g.id=ANY(p.pinned_album_ids))
        OR EXISTS (SELECT 1 FROM ${reviewSource} WHERE ${visibleReview} AND x.user_id=owner.id)
        OR EXISTS (SELECT 1 FROM music_list x ${person} WHERE ${published} AND x.user_id=owner.id))`,
};
const directorySize = 60;

// Use exactly the sitemap population. Fetch artwork and credits only for
// the visible slice, and break ties with the native catalogue ID.
export async function directory(kind: string, page: number) {
    if (kind !== "artist" && kind !== "album" && kind !== "track") return null;
    if (!Number.isInteger(page) || page < 1 || page > 100000) return null;
    const details =
        kind === "artist"
            ? sql`SELECT a.image_url image,coalesce(nullif(a.disambiguation,''),a.country) detail FROM artist a WHERE a.id=s.id`
            : kind === "album"
              ? sql`SELECT g.cover_art_url image,concat_ws(' · ',g.primary_artist_credit,extract(year FROM g.first_release_date)::int) detail FROM release_group g WHERE g.id=s.id`
              : sql`SELECT g.cover_art_url image,concat_ws(' · ',g.primary_artist_credit,g.title) detail FROM ${recordings}
                    WHERE ${edition} AND t.recording_id=s.id ORDER BY g.first_release_date,g.id LIMIT 1`;
    const entries = await rows(sql`WITH slice AS (
        SELECT id,label,display,count(*) OVER ()::int total FROM (${sources[kind]}) catalogue
        ORDER BY lower(display),id LIMIT ${directorySize} OFFSET ${(page - 1) * directorySize}
    )
    SELECT s.*,d.image,d.detail FROM slice s CROSS JOIN LATERAL (${details}) d
    ORDER BY lower(s.display),s.id`);
    if (!entries.length) return null;
    const total = Number(entries[0]!.total);
    return {
        kind,
        page,
        total,
        pages: Math.ceil(total / directorySize),
        entries: entries.map(({ total: _total, ...entry }) => entry),
    };
}

export async function sitemap(kind: string, page: number) {
    if (kind === "index") {
        const counts = await rows(
            sql.join(
                Object.entries(sources).map(
                    ([name, q]) =>
                        sql`SELECT ${name}::text AS kind,ceil(count(*)/2000.0)::int pages,ceil(count(*)::numeric/${directorySize})::int AS "directoryPages" FROM (${q}) s`,
                ),
                sql` UNION ALL `,
            ),
        );
        return { counts, ...(await filters(true)) };
    }
    if (!Object.prototype.hasOwnProperty.call(sources, kind)) return null;
    return {
        items: await rows(
            sql`SELECT id,label FROM (${sources[kind as keyof typeof sources]}) entries ORDER BY 1 LIMIT 2000 OFFSET ${(page - 1) * 2000}`,
        ),
    };
}

export const publicCatalog = new Elysia({
    prefix: "/catalog/public",
    name: "public-catalog",
})
    .onBeforeHandle(({ set }) => {
        set.headers["cache-control"] = "no-store";
        set.headers["x-robots-tag"] = "noindex";
    })
    .get(
        "/listen/:kind/:id",
        async ({ params }) =>
            streamingLinks(params.kind, params.id).catch(() => ({})),
        {
            params: t.Object({
                kind: t.Union([
                    t.Literal("artist"),
                    t.Literal("album"),
                    t.Literal("track"),
                ]),
                id: t.String({ format: "uuid" }),
            }),
        },
    )
    .get(
        "/browse/:kind",
        async ({ params, query, status }) =>
            (await directory(params.kind, query.page ?? 1)) ?? status(404),
        {
            query: t.Object({
                page: t.Optional(
                    t.Numeric({ minimum: 1, maximum: 100000, multipleOf: 1 }),
                ),
            }),
        },
    )
    .get(
        "/map/:kind",
        async ({ params, query, status }) =>
            (await sitemap(params.kind, query.page ?? 1)) ?? status(404),
        {
            query: t.Object({
                page: t.Optional(
                    t.Numeric({ minimum: 1, maximum: 100000, multipleOf: 1 }),
                ),
            }),
        },
    )
    .get(
        "/:kind",
        async ({ params, query, status }) =>
            (await publicPage(params.kind, query.key ?? "", query.page)) ??
            status(404),
        {
            query: t.Object({
                key: t.Optional(t.String({ maxLength: 150 })),
                page: t.Optional(
                    t.Numeric({ minimum: 0, maximum: 100, multipleOf: 1 }),
                ),
            }),
        },
    );

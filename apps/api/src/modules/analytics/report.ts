import { db, sql } from "@melolist/db";
import { z } from "zod";

export const reportQuery = z
    .object({
        days: z.enum(["1", "7", "30"]).default("7"),
        traffic: z
            .enum(["all", "standard", "engaged", "passive", "suspected"])
            .default("all"),
        kind: z.enum(["track", "album", "artist", "journey"]).default("track"),
        item: z.string().uuid().optional(),
        page: z.coerce.number().int().min(1).max(100000).default(1),
    })
    .refine((q) => !q.item || q.kind !== "journey");

type Query = z.infer<typeof reportQuery>;
type Label = {
    id: string;
    title: string;
    credit: string | null;
    image: string | null;
};
type Metrics = {
    views: number;
    visits: number;
    entries: number;
    engaged: number;
    clicks: number;
};
type Path = { visits: number; steps: string[] };
type Group = Path & { entry: boolean; flagged: boolean; active: boolean };
const pageSize = 20;

// Resolve only the visible page. One recording can appear on many editions.
// Pick one credit and cover with the same ordering as the public track page.
async function describe(keys: string[]) {
    const unique = [...new Set(keys.filter((key) => key.includes(":")))];
    const ids = (kind: string) =>
        unique
            .filter((key) => key.startsWith("/" + kind + ":"))
            .map((key) => key.split(":")[1]!);
    const labels = new Map<string, Label>();
    if (!unique.length) return labels;
    const { rows } = await db.execute<Label & { kind: string }>(sql`
        SELECT 'artist' AS kind,id,name AS title,disambiguation AS credit,image_url AS image
        FROM artist WHERE id=ANY(${sql.param(ids("artist"))}::uuid[])
        UNION ALL
        SELECT 'album',id,title,primary_artist_credit,cover_art_url
        FROM release_group WHERE id=ANY(${sql.param(ids("album"))}::uuid[])
        UNION ALL
        SELECT 'track', r.id, coalesce(r.title, cover.title, c.title, 'Untitled recording'),
            coalesce(cover.credit,c.artist),cover.image
        FROM recording r
        LEFT JOIN LATERAL (
            SELECT t.title,g.primary_artist_credit AS credit,g.cover_art_url AS image
            FROM release_track t JOIN release_medium m ON m.id=t.medium_id
            JOIN release e ON e.id=m.release_id JOIN release_group g ON g.id=e.release_group_id
            JOIN artist a ON a.id=g.artist_id
            WHERE t.recording_id=r.id AND e.removed_at IS NULL AND e.merged_into_id IS NULL
              AND g.removed_at IS NULL AND g.merged_into_id IS NULL
              AND a.removed_at IS NULL AND a.merged_into_id IS NULL
            ORDER BY g.first_release_date,g.id,t.id LIMIT 1
        ) cover ON true
        LEFT JOIN chart_recording c ON c.recording_id=r.id
        WHERE r.id=ANY(${sql.param(ids("track"))}::uuid[])`);
    for (const { kind, ...row } of rows)
        labels.set("/" + kind + ":" + row.id, row);
    return labels;
}

export async function analyticsReport(q: Query) {
    const focus = q.item ? "/" + q.kind + ":" + q.item : null;
    // Keep visit keys in Postgres. Group identical ordered paths before counting
    // them. Arrival order is unreliable for independent keepalive requests.
    const { rows } = await db.execute<Group>(sql`
        WITH paths AS (
            SELECT array_agg(step || coalesce(':'||item::text,'') ORDER BY position) AS steps,
                   min(position)=1 AS entry, bool_or(tag <> 'standard') AS flagged,
                   bool_or(step NOT LIKE '/%' AND step <> 'search-empty') AS active
            FROM audience_step
            WHERE received >= now() - ${Number(q.days)} * interval '24 hours'
            GROUP BY visit
            HAVING bool_or(step LIKE '/%')
            ${focus ? sql`AND bool_or(step=${"/" + q.kind} AND item=${q.item})` : sql``}
        )
        SELECT steps,entry,flagged,active,count(*)::int AS visits FROM paths
        GROUP BY steps,entry,flagged,active`);
    const catalog = new Map<string, Metrics>();
    const paths = new Map<string, Path>();
    let views = 0,
        visits = 0,
        engaged = 0,
        clicks = 0,
        flagged = 0,
        signups = 0;
    for (const group of rows) {
        const { steps, visits: n } = group;
        if (
            (q.traffic === "standard" && group.flagged) ||
            (q.traffic === "passive" && group.active) ||
            (q.traffic === "suspected" && !group.flagged) ||
            (q.traffic === "engaged" && (!group.active || group.flagged))
        )
            continue;
        visits += n;
        if (group.active) engaged += n;
        if (group.flagged) flagged += n;
        const seen = new Set<string>();
        let current: Metrics | undefined;
        for (const [index, key] of steps.entries()) {
            if (key === "signup-requested") signups += n;
            if (key === "streaming-clicked") {
                clicks += n;
                if (current) current.clicks += n;
            }
            if (!key.startsWith("/")) continue;
            views += n;
            current = undefined;
            if (!key.startsWith("/" + q.kind + ":")) continue;
            current = catalog.get(key) ?? {
                views: 0,
                visits: 0,
                entries: 0,
                engaged: 0,
                clicks: 0,
            };
            catalog.set(key, current);
            current.views += n;
            if (!index && group.entry) current.entries += n;
            if (!seen.has(key)) {
                seen.add(key);
                current.visits += n;
                if (group.active) current.engaged += n;
            }
        }
        if (q.kind === "journey" || focus) {
            const key = steps.join("|");
            const path = paths.get(key) ?? { steps, visits: 0 };
            path.visits += n;
            paths.set(key, path);
        }
    }
    const showPaths = !!focus || q.kind === "journey";
    let peakViews = 0;
    for (const row of catalog.values())
        peakViews = Math.max(peakViews, row.views);
    const count = showPaths ? paths.size : catalog.size;
    const pages = Math.max(1, Math.ceil(count / pageSize));
    const page = Math.min(q.page, pages);
    const offset = (page - 1) * pageSize;
    const ranked = showPaths
        ? []
        : [...catalog.entries()]
              .sort(
                  ([a, x], [b, y]) =>
                      y.views - x.views ||
                      y.visits - x.visits ||
                      a.localeCompare(b),
              )
              .slice(offset, offset + pageSize);
    const journeys = [...paths.entries()]
        .sort(([a, x], [b, y]) => y.visits - x.visits || a.localeCompare(b))
        .slice(offset, offset + pageSize)
        .map(([, path]) => path);
    const labels = await describe([
        ...ranked.map(([key]) => key),
        ...journeys.flatMap((path) => path.steps),
        ...(focus ? [focus] : []),
    ]);
    function label(key: string) {
        const data = labels.get(key);
        const step = key.split(":")[0]!;
        return {
            step,
            id: data?.id ?? null,
            title: data?.title ?? (key.includes(":") ? "Unavailable" : step),
            credit: data?.credit ?? null,
            image: data?.image ?? null,
        };
    }
    return {
        ...q,
        peakViews,
        page,
        pages,
        offset,
        count,
        views,
        visits,
        engaged,
        clicks,
        flagged,
        signups,
        focus: focus ? label(focus) : null,
        items: ranked.map(([key, metrics]) => ({ ...label(key), ...metrics })),
        journeys: journeys.map((path) => ({
            visits: path.visits,
            steps: path.steps.map(label),
        })),
    };
}

export type AnalyticsReport = Awaited<ReturnType<typeof analyticsReport>>;

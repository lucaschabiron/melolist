import { db, sql } from "@melolist/db";

type Kind = "album" | "recording";
type Counts = {
    total_user_count: number;
    total_listen_count: number;
    release_group_mbid?: string;
    recording_mbid?: string;
};
type Charts = {
    payload: {
        release_groups?: { release_group_mbid: string }[];
        artists?: { artist_mbid: string }[];
    };
};
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

// Logarithmic reach matters four times as much as raw playback volume.
// A trend bonus is worth less than doubling the audience.
export function popularity(users: number, plays: number, trending = false) {
    if (
        !Number.isSafeInteger(users) ||
        users <= 0 ||
        !Number.isSafeInteger(plays) ||
        plays < 0
    )
        return 0;
    return (
        0.8 * Math.log2(1 + users) +
        0.2 * Math.log2(1 + Math.min(plays, 35 * users)) +
        (trending ? 0.5 : 0)
    );
}
let lastCall = 0;
async function listen<T>(path: string, body?: object): Promise<T> {
    await Bun.sleep(Math.max(0, lastCall + 1100 - Date.now()));
    lastCall = Date.now();
    const res = await fetch("https://api.listenbrainz.org/1/" + path, {
        method: body ? "POST" : "GET",
        headers: {
            "user-agent":
                process.env.MUSICBRAINZ_USER_AGENT ??
                "MeloList/1.0 (https://melolist.com)",
            "content-type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error("ListenBrainz " + res.status + " " + path);
    return (await res.json()) as T;
}

export async function measure(
    kind: Kind,
    ids: string[],
    monthly = new Set<string>(),
) {
    if (!ids.length) return 0;
    const field = kind === "album" ? "release_group_mbid" : "recording_mbid";
    const source = await listen<Counts[]>(
        "popularity/" + (kind === "album" ? "release-group" : "recording"),
        { [field + "s"]: ids },
    );
    const pending = new Set(ids);
    const stats = source.flatMap((row) => {
        const mbid = row[field];
        if (!mbid || !uuid.test(mbid) || !pending.delete(mbid)) return [];
        const score = popularity(
            row.total_user_count,
            row.total_listen_count,
            monthly.has(mbid),
        );
        return score ? [{ mbid, score, listeners: row.total_user_count }] : [];
    });
    if (stats.length)
        await db.execute(sql`
        INSERT INTO catalog_audience (kind,mbid,score,listeners)
        SELECT ${kind},mbid,score,listeners FROM jsonb_to_recordset(${JSON.stringify(stats)}::jsonb)
            s(mbid uuid,score real,listeners integer)
        ON CONFLICT(kind,mbid) DO UPDATE SET score=excluded.score,listeners=excluded.listeners,measured_at=now()`);
    return stats.length;
}

// Sitewide album charts alone stop at 1,000. Use artist charts to widen
// the pool, then measure every candidate on its own listening figures.
export async function refreshAudience(stopped: () => boolean) {
    const charts = async (category: string, range: string) =>
        (
            await listen<Charts>(
                "stats/sitewide/" +
                    category +
                    "?range=" +
                    range +
                    "&count=1000",
            )
        ).payload;
    const albums = async (range: string) =>
        (await charts("release-groups", range))
            .release_groups!.map((x) => x.release_group_mbid)
            .filter((x) => uuid.test(x));
    const classics = await albums("all_time");
    const monthly = new Set(await albums("month"));
    const ids = new Set([...classics, ...monthly]);
    const artists = new Set<string>();
    for (const range of ["all_time", "year", "month", "this_year"]) {
        if (stopped()) return;
        for (const a of (await charts("artists", range)).artists!) {
            if (uuid.test(a.artist_mbid)) artists.add(a.artist_mbid);
        }
    }
    const { rows } = await db.execute<{ mbid: string }>(sql`
        SELECT g.mbid FROM jsonb_array_elements_text(${JSON.stringify([...artists])}::jsonb) ids(x)
        CROSS JOIN LATERAL (SELECT mbid FROM mb_catalog.album
            WHERE artist_mbid=x::uuid AND kind='album' AND coalesce(cardinality(secondary),0)=0
                AND issued<=CURRENT_DATE ORDER BY editions DESC,issued,mbid LIMIT 25) g
        UNION ALL SELECT musicbrainz_id FROM release_group WHERE musicbrainz_id IS NOT NULL AND release_type='album'
            AND removed_at IS NULL AND merged_into_id IS NULL LIMIT 60000`);
    for (const r of rows) ids.add(r.mbid);
    const batch = [...ids];
    let measured = 0;
    for (let i = 0; i < batch.length; i += 1000) {
        if (stopped()) return;
        measured += await measure("album", batch.slice(i, i + 1000), monthly);
    }
    if (!measured) throw new Error("Empty audience");
    console.info("[enrich] candidates", ids.size, "measured", measured);
}

export async function measureSongs() {
    const { rows } = await db.execute<{ id: string }>(sql`
        SELECT DISTINCT t.recording_mbid id FROM release_track t
        LEFT JOIN catalog_audience s ON s.kind='recording' AND s.mbid=t.recording_mbid
        WHERE t.recording_mbid IS NOT NULL AND (s.mbid IS NULL OR s.measured_at<now()-interval '30 days')
        ORDER BY id LIMIT 1000`);
    if (!rows.length) return;
    const ids = rows.map((r) => r.id);
    const n = await measure("recording", ids);
    // Negative cache: some recordings have no statistics. Don't starve later batches.
    await db.execute(sql`INSERT INTO catalog_audience(kind,mbid,score,listeners)
        SELECT 'recording',x::uuid,0,0 FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb) ids(x)
        ON CONFLICT(kind,mbid) DO UPDATE SET measured_at=now() WHERE catalog_audience.measured_at<now()-interval '30 days'`);
    console.info("[enrich] songs", n, "of", rows.length);
}

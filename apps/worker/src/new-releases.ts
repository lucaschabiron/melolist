import { saveSharedCredits } from "./album-credits";
import { db, sql } from "@melolist/db";
import {
    coverArtUrl,
    getReleaseGroupWithEditions,
    searchReleaseGroups,
    type MbReleaseGroup,
} from "@melolist/musicbrainz";
import { enqueueImage, queuePortrait } from "@melolist/queue";
import { listen } from "./audience";
import { joinArtistCredit } from "./mappers";

type Fresh = {
    artist_mbids?: string[];
    release_group_mbid: string;
    release_group_primary_type?: string;
    release_date: string;
    caa_id?: number;
};
type Audience = { artist_mbid: string; total_user_count: number | null };
type Pick = { artist: string; id: string; date: string; listeners: number };
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const day = 86400000;
const variousArtists = "89ad4ac3-39f7-470e-963a-56509c546377";

function eligibleDate(date: string | null | undefined, today: string) {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const age = Date.parse(today) - Date.parse(date);
    return (
        age >= 0 &&
        age <= 14 * day &&
        new Date(date).toISOString().startsWith(date)
    );
}

export function candidates(rows: Fresh[], today: string) {
    const groups = new Map<string, Pick>();
    for (const row of rows) {
        const artist = row.artist_mbids?.[0],
            id = row.release_group_mbid,
            date = row.release_date;
        if (
            !artist ||
            !uuid.test(artist) ||
            !uuid.test(id) ||
            !row.caa_id ||
            row.release_group_primary_type !== "Album" ||
            !eligibleDate(date, today)
        )
            continue;
        const previous = groups.get(id);
        if (!previous || previous.date > date)
            groups.set(id, { artist, id, date, listeners: 0 });
    }
    return [...groups.values()];
}

// New albums rarely have listening statistics yet. Halve the weight of the
// artist's reach every three days so a new record can overtake a bigger act.
function score(p: Pick, today: string) {
    return (
        p.listeners *
        2 ** ((Date.parse(p.date) - Date.parse(today)) / (3 * day))
    );
}
export function verified(
    batch: Pick[],
    groups: MbReleaseGroup[],
    today: string,
) {
    const byId = new Map(batch.map((p) => [p.id, p]));
    return groups.flatMap((group) => {
        const pick = byId.get(group.id),
            date = group["first-release-date"];
        const artist = group["artist-credit"]?.[0]?.artist;
        if (
            !pick ||
            !artist?.name ||
            artist.id !== pick.artist ||
            /^\[.*\]$/.test(artist.name) ||
            artist.id === variousArtists ||
            !group.title ||
            group["primary-type"] !== "Album" ||
            group["secondary-types"]?.length ||
            !date ||
            !eligibleDate(date, today) ||
            date > pick.date ||
            /\b(?:anniversary edition|expanded edition|deluxe edition|remastered)\b/i.test(
                group.title,
            )
        )
            return [];
        return [{ ...pick, date, group, credit: artist }];
    });
}

async function selection(today: string) {
    const feed = await listen<{ payload: { releases: Fresh[] } }>(
        "explore/fresh-releases?days=14",
    );
    const albums = candidates(feed.payload.releases, today);
    const artists = [...new Set(albums.map((p) => p.artist))];
    const counts = new Map<string, number>();
    for (let i = 0; i < Math.min(artists.length, 4000); i += 1000) {
        const stats = await listen<Audience[]>("popularity/artist", {
            artist_mbids: artists.slice(i, i + 1000),
        });
        for (const row of stats) {
            const n = row.total_user_count;
            if (n && Number.isSafeInteger(n) && n > 0 && n <= 2147483647)
                counts.set(row.artist_mbid, n);
        }
    }
    for (const p of albums) p.listeners = counts.get(p.artist) ?? 0;
    return verifyBatches(albums, today);
}

// Check all batches before retrying busy ones. Never discard an entire
// refresh just because one search timed out or the first batch was busy.
export async function verifyBatches(
    albums: Pick[],
    today: string,
    search = searchReleaseGroups,
    pause = Bun.sleep,
    lookup = getReleaseGroupWithEditions,
) {
    const order = (a: Pick, b: Pick) =>
        score(b, today) - score(a, today) || a.id.localeCompare(b.id);
    const ranked = albums
        .filter((p) => p.listeners)
        .sort(order)
        .slice(0, 100);
    const results: ReturnType<typeof verified> = [];
    const pending: Pick[][] = [];
    for (let i = 0; i < ranked.length; i += 25)
        pending.push(ranked.slice(i, i + 25));
    let failure: unknown;
    for (let round = 0; round < 3 && pending.length; round++) {
        if (round) await pause(round * 5000);
        for (const batch of pending.splice(0)) {
            const query =
                "rgid:(" +
                batch.map((p) => p.id).join(" OR ") +
                ") AND primarytype:album AND status:official";
            try {
                const matches = await search(query, 25);
                results.push(
                    ...verified(batch, matches["release-groups"], today),
                );
            } catch (error) {
                const status = (error as { status?: number }).status;
                if (status && status < 500) throw error;
                failure = error;
                pending.push(batch);
            }
        }
    }
    // The search index can be down while direct lookups still work.
    // Use the same shared rate limiter and stop early on a wider outage.
    if (pending.length && !results.length) {
        let errors = 0;
        const found = new Set<string>();
        for (const pick of ranked.slice(0, 40)) {
            if (found.has(pick.artist)) continue;
            try {
                const group = await lookup(pick.id);
                errors = 0;
                if (
                    !group.releases.some(
                        (r) =>
                            r.status === "Official" &&
                            r.date &&
                            eligibleDate(r.date, today),
                    )
                )
                    continue;
                const [album] = verified([pick], [group], today);
                if (album) {
                    results.push(album);
                    found.add(pick.artist);
                    if (found.size >= 12) break;
                }
            } catch (e) {
                if ((e as { status?: number }).status === 404) continue;
                failure = e;
                if (++errors >= 3) break;
            }
        }
        if (!results.length) throw failure;
        console.info("[new-releases] direct lookups", results.length);
    }
    const seen = new Set<string>();
    const picks = results
        .sort(order)
        .filter((p) => {
            if (seen.has(p.artist)) return false;
            seen.add(p.artist);
            return true;
        })
        .slice(0, 36);
    return { picks, incomplete: pending.length > 0 };
}

export async function saveNewReleases(picks: ReturnType<typeof verified>) {
    if (!picks.length)
        throw new Error("ListenBrainz returned no verified albums");
    // Only materialize the album cards. Editions follow the usual on-demand
    // path. Never overwrite curated metadata or resurrect a removed record.
    await db.transaction(async (tx) => {
        for (const { id, group, credit, date, listeners } of picks) {
            await tx.execute(sql`
                INSERT INTO artist(musicbrainz_id,name,sort_name,disambiguation)
                VALUES(${credit.id},${credit.name},${credit["sort-name"] ?? credit.name},${credit.disambiguation ?? null})
                ON CONFLICT(musicbrainz_id) DO NOTHING`);
            await tx.execute(sql`
                INSERT INTO release_group(musicbrainz_id,artist_id,primary_artist_credit,title,release_type,secondary_types,first_release_date,cover_art_url,last_fetched_at,releases_status)
                SELECT ${id},a.id,${joinArtistCredit(group["artist-credit"], credit.name)},${group.title},'album','{}',${date},${coverArtUrl(id)},now(),'pending'
                FROM artist a WHERE a.musicbrainz_id=${credit.id} AND a.removed_at IS NULL AND a.merged_into_id IS NULL
                ON CONFLICT(musicbrainz_id) DO NOTHING`);
            await saveSharedCredits(tx, group);
            await tx.execute(sql`
                INSERT INTO catalog_new_release(release_group_id,artist_listeners)
                SELECT id,${listeners} FROM release_group WHERE musicbrainz_id=${id}
                AND removed_at IS NULL AND merged_into_id IS NULL AND first_release_date=${date}
                ON CONFLICT(release_group_id) DO UPDATE SET artist_listeners=excluded.artist_listeners`);
        }
        await tx.execute(sql`DELETE FROM catalog_new_release n USING release_group g
            WHERE g.id=n.release_group_id AND g.first_release_date < current_date-27`);
    });
}

export async function refreshNewReleases(today: string) {
    const { picks, incomplete } = await selection(today);
    await saveNewReleases(picks);
    const jobs = await Promise.allSettled(
        picks.flatMap((p) => [
            enqueueImage("covers", p.id),
            queuePortrait(p.artist),
        ]),
    );
    console.info(
        "[new-releases] verified",
        picks.length,
        incomplete ? "partial" : "complete",
        "images deferred",
        jobs.filter((j) => j.status === "rejected").length,
    );
    return incomplete;
}

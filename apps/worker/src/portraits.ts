import { Worker } from "bullmq";
import { db, sql } from "@melolist/db";
import { artistProfile, getArtist } from "@melolist/musicbrainz";
import {
    getQueueRedis,
    PORTRAITS,
    queuePortrait,
    type PortraitJob,
} from "@melolist/queue";
import { cacheImage, type imageStore } from "./images";

type Store = NonNullable<ReturnType<typeof imageStore>>;
type Candidate = { mbid: string; name: string };

async function findPhoto(row: Candidate) {
    // Wikidata's reverse lookup is independent of MusicBrainz uptime.
    const hint = process.env.REDIS_URL
        ? await getQueueRedis()
              .get("catalog:services:" + row.mbid)
              .catch(() => null)
        : null;
    const deezer = hint ? JSON.parse(hint).deezer : undefined;
    const relations =
        deezer && /^[1-9]\d{0,14}$/.test(deezer)
            ? [
                  {
                      type: "free streaming",
                      url: {
                          resource: "https://www.deezer.com/artist/" + deezer,
                      },
                  },
              ]
            : [];
    const linked = await artistProfile(
        { id: row.mbid, name: row.name, relations },
        true,
    ).catch(() => null);
    if (linked?.imageUrl) return linked;
    const mb = await getArtist(row.mbid);
    if (mb.id !== row.mbid) return null;
    return artistProfile(mb);
}
export async function fillPortrait(store: Store, mbid: string) {
    const {
        rows: [current],
    } = await db.execute<{ name: string; skip: boolean }>(sql`
        SELECT name,image_url IS NOT NULL OR removed_at IS NOT NULL OR merged_into_id IS NOT NULL AS skip
        FROM artist WHERE musicbrainz_id=${mbid}`);
    if (current?.skip) return "skipped";
    let name = current?.name;
    if (!current) {
        const {
            rows: [entry],
        } = await db.execute<{ name: string }>(
            sql`SELECT name FROM mb_catalog.artist WHERE mbid=${mbid}`,
        );
        name = entry?.name;
    }
    if (!name) return "skipped";
    const result = await findPhoto({ name, mbid });
    if (!result?.imageUrl || !result.profile.photo) return "missing";
    const photo = result.profile.photo;
    const url = photo.deezerId
        ? result.imageUrl
        : await cacheImage(store, { kind: "artists", mbid }, result.imageUrl);
    if (!url) return "missing";
    // Fill missing bios when a source is available. Keep curated bios,
    // manual selections and profile refreshes that won the race.
    const patch = JSON.stringify({ photo });
    const base = JSON.stringify({
        type: result.profile.type,
        genres: [],
        connections: [],
        article: result.profile.article,
        partial: true,
    });
    const changed = await db.execute(sql`
        INSERT INTO artist(musicbrainz_id,name,sort_name,image_url,profile,bio)
        VALUES(${mbid},${name},${name},${url},${base}::jsonb||${patch}::jsonb,${result.profile.article ? result.bio : null})
        ON CONFLICT(musicbrainz_id) DO UPDATE SET image_url=excluded.image_url,
            bio=coalesce(artist.bio,excluded.bio),profile=coalesce(artist.profile,${base}::jsonb)||${patch}::jsonb|| CASE WHEN artist.bio IS NULL AND excluded.bio IS NOT NULL THEN jsonb_build_object('article',excluded.profile->'article') ELSE '{}'::jsonb END
        WHERE artist.image_url IS NULL AND artist.removed_at IS NULL AND artist.merged_into_id IS NULL`);
    return !changed.rowCount
        ? "skipped"
        : photo.deezerId
          ? "deezer"
          : "commons";
}

export function startPortraits(store: Store) {
    const counts = { commons: 0, deezer: 0, missing: 0, skipped: 0, errors: 0 };
    const worker = new Worker<PortraitJob>(
        PORTRAITS,
        async ({ data }) => {
            const state = await fillPortrait(store, data.mbid);
            counts[state]++;
        },
        {
            connection: getQueueRedis(),
            concurrency: 4,
            limiter: { max: 1, duration: 1050 },
        },
    );
    worker.on("failed", () => {
        counts.errors++;
    });
    worker.on("error", () => console.warn("[portraits] queue unavailable"));
    const report = setInterval(() => {
        if (Object.values(counts).some(Boolean))
            console.info("[portraits] totals", JSON.stringify(counts));
    }, 60000);
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let after: string | null = null;
    async function scan() {
        let delay = 900000;
        try {
            const { rows } = await db.execute<{ mbid: string }>(sql`
              SELECT musicbrainz_id AS mbid FROM artist
              WHERE image_url IS NULL AND musicbrainz_id IS NOT NULL
              AND removed_at IS NULL AND merged_into_id IS NULL
              ${after ? sql`AND musicbrainz_id>${after}::uuid` : sql``}
              ORDER BY musicbrainz_id LIMIT 400`);
            for (let i = 0; i < rows.length && !stopped; i += 40) {
                await Promise.all(
                    rows.slice(i, i + 40).map((r) => queuePortrait(r.mbid)),
                );
            }
            console.info("[portraits] candidates", rows.length);
            after = rows.length === 400 ? rows[rows.length - 1]!.mbid : null;
            if (after) delay = 360000;
        } catch {
            console.warn("[portraits] scan deferred");
            delay = 60000;
        }
        if (!stopped) timer = setTimeout(scan, delay);
    }
    void scan();
    return async () => {
        stopped = true;
        clearInterval(report);
        clearTimeout(timer);
        await worker.close();
    };
}

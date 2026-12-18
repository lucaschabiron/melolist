import { createHash } from "node:crypto";
import sharp from "sharp";
import { db, eq, artist, and, sql } from "@melolist/db";
import { coverArtUrl, MusicbrainzError } from "@melolist/musicbrainz";
import { loadArtist } from "./processors/fetch-artist";
import type { ImageJob } from "@melolist/queue";

const maxBytes = 10 * 1024 * 1024;
const mbidPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

function setting(value: string) {
    return value
        .trim()
        .replace(/^"(.*)"$|^'(.*)'$/, "$1$2")
        .trim();
}

// Cloudflare displays both the account ID and an S3 endpoint. Only ever
// send signed requests to the Cloudflare storage domain.
export function storageEndpoint(value: string) {
    const match = setting(value).match(
        /^(?:https:\/\/)?([a-f0-9]{32})(?:(\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com(?:\/[a-z0-9.-]*)?)?$/i,
    );
    if (!match) throw new Error("Invalid IMAGES_R2_ACCOUNT_ID");
    return `https://${match[1]}${match[2] ?? ""}.r2.cloudflarestorage.com`;
}

export function publicBase(value: string) {
    const host = setting(value)
        .replace(/^https?:\/\//i, "")
        .replace(/\/+$/, "");
    if (
        !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(host) ||
        host.endsWith(".cloudflarestorage.com")
    )
        throw new Error("Invalid IMAGES_R2_PUBLIC_BASE_URL");
    return "https://" + host;
}

export function imageStore() {
    const {
        IMAGES_R2_ACCOUNT_ID: account,
        IMAGES_R2_BUCKET: bucket,
        IMAGES_R2_ACCESS_KEY_ID: accessKeyId,
        IMAGES_R2_SECRET_ACCESS_KEY: secretAccessKey,
        IMAGES_R2_PUBLIC_BASE_URL: base,
    } = process.env;
    if (!account || !bucket || !accessKeyId || !secretAccessKey || !base)
        return null;
    const endpoint = storageEndpoint(account);
    const origin = publicBase(base);
    if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(setting(bucket)))
        throw new Error("Invalid IMAGES_R2_BUCKET");
    return {
        base: origin,
        client: new Bun.S3Client({
            endpoint,
            bucket: setting(bucket),
            region: "auto",
            accessKeyId: setting(accessKeyId),
            secretAccessKey: setting(secretAccessKey),
        }),
    };
}

export function allowedSource(url: URL, kind: ImageJob["kind"]) {
    if (url.protocol !== "https:" || url.port || url.username || url.password)
        return false;
    const host = url.hostname;
    return kind === "covers"
        ? host === "coverartarchive.org" ||
              host === "archive.org" ||
              host.endsWith(".archive.org")
        : host === "commons.wikimedia.org" ||
              host === "thumb.wikimedia.org" ||
              host === "upload.wikimedia.org";
}

export async function thumbnail(source: string, kind: ImageJob["kind"]) {
    let url = new URL(source);
    const signal = AbortSignal.timeout(20000);
    for (let i = 0; i < 6; i++) {
        if (!allowedSource(url, kind)) throw new Error("Unexpected image host");
        const response = await fetch(url, {
            redirect: "manual",
            signal,
            headers: {
                "User-Agent":
                    process.env.MUSICBRAINZ_USER_AGENT ?? "MeloList/0.1",
                Accept: "image/jpeg,image/webp,image/png,image/avif",
            },
        });
        const location = response.headers.get("location");
        if (response.status >= 300 && response.status < 400 && location) {
            await response.body?.cancel();
            url = new URL(location, url);
            continue;
        }
        if (!response.ok) {
            await response.body?.cancel();
            if (response.status === 404 || response.status === 410) return null;
            throw new Error(`Image source returned ${response.status}`);
        }
        if (
            !response.body ||
            Number(response.headers.get("content-length")) > maxBytes ||
            !/^image\/(jpeg|png|webp|avif|gif)(;|$)/i.test(
                response.headers.get("content-type") ?? "",
            )
        ) {
            await response.body?.cancel();
            throw new Error("Unsupported or oversized image");
        }
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of response.body) {
            size += chunk.byteLength;
            if (size > maxBytes) throw new Error("Image exceeds byte limit");
            chunks.push(Buffer.from(chunk));
        }
        const input = sharp(Buffer.concat(chunks), {
            limitInputPixels: 24000000,
            failOn: "error",
        });
        if (
            !["jpeg", "png", "webp", "heif", "gif"].includes(
                (await input.metadata()).format ?? "",
            )
        )
            throw new Error("Unsupported image format");
        const edge = kind === "artists" ? 1280 : 800;
        return input
            .rotate()
            .resize(edge, edge, { fit: "inside", withoutEnlargement: true })
            .webp({ quality: 84 })
            .toBuffer();
    }
    throw new Error("Too many redirects");
}

type Store = NonNullable<ReturnType<typeof imageStore>>;
const immutable = "public, max-age=31536000, immutable";

async function put(store: Store, path: string, bytes: Buffer) {
    // Bun.S3File.write does not expose Cache-Control. Sign only this object
    // and never forward a signed PUT to a redirect or include it in logs.
    const signed = store.client
        .file(path)
        .presign({ method: "PUT", expiresIn: 120 });
    const response = await fetch(signed, {
        method: "PUT",
        redirect: "error",
        signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "image/webp", "Cache-Control": immutable },
        body: new Uint8Array(bytes),
    });
    if (!response.ok)
        throw new Error("R2 upload failed (" + response.status + ")");
}

function oldObject(store: Store, job: ImageJob, src: string) {
    const prefix = store.base + "/" + job.kind + "/" + job.mbid.toLowerCase();
    if (
        !src.startsWith(prefix) ||
        !/^(-[a-f0-9]{16})?\.webp$/.test(src.slice(prefix.length))
    )
        return null;
    return src.slice(store.base.length + 1);
}

export async function cacheImage(store: Store, job: ImageJob, source: string) {
    if (!mbidPattern.test(job.mbid)) throw new Error("Invalid image ID");
    const legacy = oldObject(store, job, source);
    const version = createHash("sha256")
        .update("v2:" + source)
        .digest("hex")
        .slice(0, 16);
    const prefix =
        job.kind + "/" + job.mbid.toLowerCase() + "-" + version + "-";
    const path = prefix + "full.webp";
    // Publish the full object last. Its presence means both derivatives exist.
    if (!(await store.client.file(path).exists())) {
        const image = legacy
            ? Buffer.from(await store.client.file(legacy).arrayBuffer())
            : await thumbnail(source, job.kind);
        if (!image) return null;
        await Promise.all(
            [160, 320].map(async (width) => {
                const bytes = await sharp(image, { limitInputPixels: 24000000 })
                    .resize({ width, withoutEnlargement: true })
                    .webp({ quality: 79 })
                    .toBuffer();
                return put(store, prefix + width + ".webp", bytes);
            }),
        );
        await put(store, path, image);
    }
    const url = store.base + "/" + path;
    const check = await fetch(url, {
        method: "HEAD",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
    });
    if (
        !check.ok ||
        !check.headers.get("content-type")?.startsWith("image/webp")
    )
        throw new Error("Public image check failed (" + check.status + ")");
    return url;
}

export async function processImage(store: Store, job: ImageJob) {
    const { kind, mbid } = job;
    if (kind === "covers") {
        const {
            rows: [row],
        } = await db.execute<{
            src: string | null;
            edition: string | null;
        }>(sql`
           SELECT g.cover_art_url src,d.cover_edition edition FROM release_group g
           LEFT JOIN catalog_album_metadata d ON d.album_id=g.id
           WHERE g.musicbrainz_id=${mbid} AND g.removed_at IS NULL AND g.merged_into_id IS NULL`);
        if (!row) return;
        const source =
            row.src === null || row.src === coverArtUrl(mbid)
                ? coverArtUrl(mbid) + "-500"
                : oldObject(store, job, row.src)
                  ? row.src
                  : null;
        if (!source) return;
        let url = await cacheImage(store, job, source);
        if (!url && row.edition)
            url = await cacheImage(
                store,
                job,
                "https://coverartarchive.org/release/" +
                    row.edition +
                    "/front-500",
            );
        if (url)
            await db.execute(sql`UPDATE release_group SET cover_art_url=${url} WHERE musicbrainz_id=${mbid}
           AND removed_at IS NULL AND merged_into_id IS NULL AND cover_art_url IS NOT DISTINCT FROM ${row.src}`);
    } else {
        const [row] = await db
            .select({ src: artist.imageUrl })
            .from(artist)
            .where(eq(artist.musicbrainzId, mbid));
        if (
            !row?.src ||
            (!oldObject(store, job, row.src) &&
                !allowedSource(new URL(row.src), "artists"))
        )
            return;
        const url = await cacheImage(store, job, row.src);
        if (url)
            await db
                .update(artist)
                .set({ imageUrl: url })
                .where(
                    and(
                        eq(artist.musicbrainzId, mbid),
                        eq(artist.imageUrl, row.src),
                    ),
                );
    }
}

// Unlike normal artist jobs, the optional startup check runs outside BullMQ.
async function sampleArtist(id: string) {
    for (let attempt = 0; ; attempt++) {
        try {
            return await loadArtist(id);
        } catch (error) {
            if (
                !(error instanceof MusicbrainzError) ||
                error.status !== 503 ||
                attempt >= 3
            )
                throw error;
            await Bun.sleep(4000 * 2 ** attempt);
        }
    }
}

// Check both image sources against a new bucket without creating catalog rows.
export async function verifyImages(store: Store) {
    const mbid = "b1392450-e666-3926-a536-22c65f834433";
    const url = await cacheImage(
        store,
        { kind: "covers", mbid },
        coverArtUrl(mbid) + "-500",
    );
    if (!url) throw new Error("Sample cover unavailable");
    console.info("[images] R2 cover verified", url);
    for (const id of [
        "a74b1b7f-71a5-4011-9441-d0b5e4122711",
        "87c5dedd-371d-4a53-9f7f-80522fb7f3cb",
    ]) {
        const { mb: artist, imageUrl, profile, bio } = await sampleArtist(id);
        if (!imageUrl) throw new Error("Sample portrait unavailable");
        const portrait = await cacheImage(
            store,
            { kind: "artists", mbid: id },
            imageUrl,
        );
        if (!portrait) throw new Error("Sample portrait unavailable");
        console.info(
            "[images] R2 portrait verified",
            artist.name,
            portrait,
            JSON.stringify({
                bio: !!bio,
                partial: profile.partial,
                genres: profile.genres.length,
                connections: profile.connections.length,
            }),
        );
    }
}

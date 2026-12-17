import { test, expect, afterEach } from "bun:test";
import sharp from "sharp";
import {
    allowedSource,
    cacheImage,
    thumbnail,
    publicBase,
    storageEndpoint,
} from "./images";

const original = globalThis.fetch;
afterEach(() => {
    globalThis.fetch = original;
});
const src =
    "https://coverartarchive.org/release-group/b1392450-e666-3926-a536-22c65f834433/front-500";
const job = {
    kind: "covers" as const,
    mbid: "b1392450-e666-3926-a536-22c65f834433",
};

test("only permitted HTTPS image hosts and redirect targets", async () => {
    expect(
        allowedSource(
            new URL("https://ia801.us.archive.org/cover.jpg"),
            "covers",
        ),
    ).toBe(true);
    expect(
        allowedSource(
            new URL("https://upload.wikimedia.org/file.jpg"),
            "artists",
        ),
    ).toBe(true);
    expect(
        allowedSource(
            new URL(
                "https://thumb.wikimedia.org/wikipedia/commons/thumb/a.jpg",
            ),
            "artists",
        ),
    ).toBe(true);
    for (const url of [
        "https://archive.org.example.com",
        "http://archive.org/file",
        "https://archive.org:444",
        "https://archive.org@localhost/",
    ]) {
        expect(allowedSource(new URL(url), "covers")).toBe(false);
    }
    globalThis.fetch = (async () =>
        Response.redirect(
            "https://unrelated.example/",
        )) as unknown as typeof fetch;
    await expect(thumbnail(src, "covers")).rejects.toThrow(
        "Unexpected image host",
    );
});

test("reject oversized images, skip missing art", async () => {
    globalThis.fetch = (async () =>
        new Response(null, { status: 404 })) as unknown as typeof fetch;
    expect(await thumbnail(src, "covers")).toBeNull();
    globalThis.fetch = (async () =>
        new Response("bad", {
            headers: {
                "content-type": "image/png",
                "content-length": "16000000",
            },
        })) as unknown as typeof fetch;
    await expect(thumbnail(src, "covers")).rejects.toThrow("oversized");
});

test("cache once and return the R2 URL only after a public check", async () => {
    const image = await sharp({
        create: { width: 950, height: 475, channels: 3, background: "#eef" },
    })
        .png()
        .toBuffer();
    const writes = new Map<string, number>();
    let available = false;
    const store = {
        base: "https://images.example.com",
        client: {
            file: (key: string) => ({
                exists: async () => writes.has(key),
                presign: () => "https://bucket.invalid/" + key,
            }),
        },
    } as unknown as Parameters<typeof cacheImage>[0];
    globalThis.fetch = (async (url: string, options?: RequestInit) => {
        if (options?.method === "PUT") {
            expect(new Headers(options.headers).get("cache-control")).toBe(
                "public, max-age=31536000, immutable",
            );
            const key = new URL(url).pathname.slice(1);
            const meta = await sharp(options.body as Uint8Array).metadata();
            expect(meta.format).toBe("webp");
            expect(writes.has(key)).toBe(false);
            writes.set(key, meta.width!);
            return new Response(null);
        }
        return String(url) === src
            ? new Response(new Uint8Array(image), {
                  headers: { "Content-Type": "image/png" },
              })
            : new Response(null, {
                  status: available ? 200 : 404,
                  headers: { "Content-Type": "image/webp" },
              });
    }) as unknown as typeof fetch;
    await expect(cacheImage(store, job, src)).rejects.toThrow(
        "Public image check failed",
    );
    available = true;
    const url = await cacheImage(store, job, src);
    expect(url?.endsWith("-full.webp")).toBe(true);

    expect([...writes.values()].sort((a, b) => a - b)).toEqual([160, 320, 800]);
    expect(writes.get(url!.slice(store.base.length + 1))).toBe(800);
    expect(
        writes.get(
            url!.slice(store.base.length + 1).replace("-full.", "-160."),
        ),
    ).toBe(160);
});

test("normalize R2 dashboard fields and refuse other signing endpoints", () => {
    const id = "a".repeat(32);
    const endpoint = `https://${id}.r2.cloudflarestorage.com`;
    expect(storageEndpoint(id)).toBe(endpoint);
    expect(storageEndpoint(endpoint + "/melolist-images")).toBe(endpoint);
    expect(() => storageEndpoint(endpoint + ".example.com")).toThrow(
        "IMAGES_R2_ACCOUNT_ID",
    );
    expect(publicBase(' "images.melolist.com/" ')).toBe(
        "https://images.melolist.com",
    );
    expect(() => publicBase(endpoint)).toThrow("IMAGES_R2_PUBLIC_BASE_URL");
});

test("a new portrait bypasses the cached object for the previous source", async () => {
    const store = {
        base: "https://images.example.com",
        client: { file: () => ({ exists: async () => true }) },
    } as unknown as Parameters<typeof cacheImage>[0];
    globalThis.fetch = (async () =>
        new Response(null, {
            headers: { "Content-Type": "image/webp" },
        })) as unknown as typeof fetch;
    const portrait = { kind: "artists" as const, mbid: job.mbid };
    const first = "https://upload.wikimedia.org/portrait.jpg";
    const second = "https://upload.wikimedia.org/new.jpg";
    const previous = await cacheImage(store, portrait, first);
    expect(await cacheImage(store, portrait, first)).toBe(previous);
    expect(await cacheImage(store, portrait, second)).not.toBe(previous);
    expect(previous).toStartWith(store.base + "/artists/" + job.mbid + "-");
});

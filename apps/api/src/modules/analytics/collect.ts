import { Elysia } from "elysia";
import { z } from "zod";
import { audienceStep, db, sql } from "@melolist/db";
import { adminConfigured } from "./access";
import { localAlbum, localArtist, resolveRecording } from "../catalog/identity";

const hit = z
    .object({
        visit: z.string().uuid(),
        position: z.number().int().min(1).max(200),
        step: z.enum([
            "/",
            "/discover",
            "/profile",
            "/community",
            "/charts",
            "/rankings",
            "/guides",
            "/releases",
            "/library",
            "/album",
            "/artist",
            "/track",
            "streaming-opened",
            "streaming-clicked",
            "search-submitted",
            "search-empty",
            "search-selected",
            "catalog-clicked",
            "review-clicked",
            "signup-clicked",
            "signup-started",
            "signup-requested",
            "login-clicked",
            "login-succeeded",
            "rating-started",
            "album-rated",
            "track-rated",
            "library-added",
            "favorite-added",
            "queue-added",
            "listen-started",
            "listen-saved",
            "review-created",
            "duel-voted",
            "import-applied",
        ]),
        item: z.string().uuid().optional(),
        tag: z.enum(["standard", "automated", "rapid"]),
    })
    .strict();

async function canonicalId(step: string, id: string) {
    if (step === "/artist") return (await localArtist(id))?.id;
    if (step === "/album") return (await localAlbum(id))?.id;
    if (step === "/track") return (await resolveRecording(id))?.id;
}

// Bound unauthenticated writes per API replica without keeping client addresses.
let until = 0;
let remaining = 0;
export const audienceController = new Elysia({ name: "audience" }).post(
    "/catalog/audience",
    async ({ request, status }) => {
        if (!adminConfigured()) return status(404);
        const h = request.headers;
        if (
            !process.env.APP_URL ||
            h.get("origin") !== new URL(process.env.APP_URL).origin
        )
            return status(403);
        if (h.get("dnt") === "1" || h.get("sec-gpc") === "1")
            return status(204);
        if (
            h.get("content-type")?.split(";")[0] !== "application/json" ||
            !request.body
        )
            return status(415);
        // Check the stream too. A proxy can forward a request without a length.
        const reader = request.body.getReader();
        const bytes = new Uint8Array(1024);
        let length = 0;
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (length + value.length > bytes.length) {
                    await reader.cancel();
                    return status(413);
                }
                bytes.set(value, length);
                length += value.length;
            }
        } finally {
            reader.releaseLock();
        }
        const parsed = hit.safeParse(
            await new Response(bytes.subarray(0, length))
                .json()
                .catch(() => null),
        );
        if (!parsed.success) return status(400);
        const { step, item, visit, position, tag } = parsed.data;
        const music =
            step === "/album" || step === "/track" || step === "/artist";
        if (music !== !!item) return status(400);
        const now = Date.now();
        if (now >= until) {
            until = now + 60000;
            remaining = 600;
        }
        if (remaining-- <= 0) return status(429);
        const id = item ? await canonicalId(step, item.toLowerCase()) : null;
        if (item && !id) return status(400);
        await db
            .insert(audienceStep)
            .values({ visit, position, step, item: id, tag })
            .onConflictDoNothing();
        return status(204);
    },
    { parse: "none" },
);

export async function expireAudience() {
    await db.execute(
        sql`DELETE FROM audience_step WHERE received < now() - interval '30 days'`,
    );
}

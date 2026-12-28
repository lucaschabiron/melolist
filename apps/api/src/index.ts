import { publicCatalog } from "./modules/catalog/public";
import { importController } from "./modules/imports";
import { Elysia } from "elysia";
import { db, preview, sql } from "@melolist/db";
import { readAvatar } from "@melolist/storage";
import { cors } from "@elysiajs/cors";
import { authController } from "./modules/auth";
import { catalogController } from "./modules/catalog";
import { userController } from "./modules/user";
import {
    audienceController,
    expireAudience,
} from "./modules/analytics/collect";

if (preview) {
    // No writes to the production avatar bucket or image queue from a PR.
    process.env.R2_ACCESS_KEY_ID = "";
    process.env.R2_SECRET_ACCESS_KEY = "";
    process.env.CATALOG_IMAGE_CACHE = "false";
    console.info("[preview] demo enabled", preview);
}

const app = new Elysia()
    .use(
        cors({
            origin: preview ?? Bun.env.APP_URL,
            methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            credentials: true,
            allowedHeaders: ["Content-Type", "Authorization"],
        }),
    )
    .get("/health", async ({ status }) => {
        try {
            await db.execute(sql`SELECT 1 FROM user_library_item LIMIT 1`);
            return { ready: true };
        } catch {
            return status(503, { ready: false });
        }
    })
    .get(
        "/avatars/:userId/:file",
        async ({ params, status }) =>
            (await readAvatar(params.userId, params.file)) ?? status(404),
    )
    .use(authController)
    .use(audienceController)
    .use(publicCatalog)
    .use(catalogController)
    .use(userController)
    .use(importController)
    .listen(process.env.PORT ?? 3000);

export type App = typeof app;
export type { AnalyticsReport } from "./modules/analytics/report";
export type { MembersReport } from "./modules/analytics/members";
if (!preview) {
    const expire = () =>
        expireAudience().catch(() =>
            console.warn("[analytics] cleanup failed"),
        );
    void expire();
    setInterval(expire, 60 * 60 * 1000).unref();
}
console.log(
    `🦊 Elysia is running at ${app.server?.hostname}:${app.server?.port}`,
);

if (!preview && process.env.CHECK_SEARCH_ON_START === "true") {
    void import("./modules/catalog/verify-search")
        .then(({ verifySearch }) => verifySearch())
        .catch(() => console.warn("[search] Catalog check failed"));
}
export type { HomeFeed, HomeDiscovery } from "./modules/user/home";

export type { CommentPage, Reactions } from "./modules/user/interactions";

// Aggregate counts only. Avoid reading the multi-million-row source snapshot.
if (process.env.RAILWAY_ENVIRONMENT_ID) {
    void db
        .execute(
            sql`
        SELECT (SELECT count(*) FROM recording) AS recordings,
          (SELECT count(*) FROM release_track) AS appearances,
          (SELECT count(*) FROM user_track_rating) AS ratings,
          (SELECT count(*) FROM user_track_rating u LEFT JOIN recording r ON r.id=u.recording_id
             WHERE r.id IS NULL) AS missing_recordings,
          (SELECT coalesce(sum(cardinality(pinned_album_ids)),0) FROM user_profile) AS pins,
          (SELECT count(*) FROM user_profile WHERE
             cardinality(pinned_album_ids) <> cardinality("pinnedReleaseGroupIds")) AS incomplete_profiles
    `,
        )
        .then(({ rows }) =>
            console.info("[catalog] identity check", JSON.stringify(rows[0])),
        )
        .catch(() => console.warn("[catalog] identity check failed"));
}

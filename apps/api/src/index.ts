import { Elysia } from "elysia";
import { db, sql } from "@melolist/db";
import { readAvatar } from "@melolist/storage";
import { cors } from "@elysiajs/cors";
import { authController } from "./modules/auth";
import { catalogController } from "./modules/catalog";
import { userController } from "./modules/user";

const app = new Elysia()
    .use(
        cors({
            origin: Bun.env.APP_URL,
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
    .use(catalogController)
    .use(userController)
    .listen(process.env.PORT ?? 3000);

export type App = typeof app;
console.log(
    `🦊 Elysia is running at ${app.server?.hostname}:${app.server?.port}`,
);

if (process.env.CHECK_SEARCH_ON_START === "true") {
    void import("./modules/catalog/verify-search")
        .then(({ verifySearch }) => verifySearch())
        .catch(() => console.warn("[search] Catalog check failed"));
}
export type { HomeFeed, HomeDiscovery } from "./modules/user/home";

export type { CommentPage, Reactions } from "./modules/user/interactions";

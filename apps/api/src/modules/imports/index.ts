import { Elysia, t } from "elysia";
import { albumImport, importToken, db, eq, sql, and, desc } from "@melolist/db";
import { authPlugin } from "../../lib/auth-plugin";
import { resolveAlbum } from "../catalog/hybrid";
import { handleMcp, issueToken, purgeExpired } from "./mcp";
import { applyImport, matches, owned, preview } from "./store";

const uuid = t.String({ format: "uuid" });
const params = t.Object({ id: uuid });
const pendingCleanup = () =>
    void purgeExpired().catch(() =>
        console.warn("[imports] Expiry cleanup failed"),
    );
pendingCleanup();
setInterval(pendingCleanup, 3600000).unref();

export const importController = new Elysia({ name: "imports" })
    .use(authPlugin)
    .onBeforeHandle(({ set, request, status }) => {
        set.headers["cache-control"] = "private, no-store";
        if (
            request.method !== "GET" &&
            request.headers.has("origin") &&
            request.headers.get("origin") !== process.env.APP_URL
        )
            return status(403);
    })
    .post("/mcp", ({ request }) => handleMcp(request), { parse: "none" })
    .get("/mcp", ({ status }) => status(405))
    .group("/users/me/imports", (api) =>
        api
            .get(
                "/",
                async ({ user }) => {
                    const [key] = await db
                        .select({ expiresAt: importToken.expiresAt })
                        .from(importToken)
                        .where(
                            and(
                                eq(importToken.userId, user.id),
                                sql`expires_at>now()`,
                            ),
                        );
                    const drafts = await db
                        .select({
                            id: albumImport.id,
                            source: albumImport.source,
                            count: albumImport.count,
                            imported: albumImport.imported,
                            expiresAt: albumImport.expiresAt,
                        })
                        .from(albumImport)
                        .where(
                            and(
                                eq(albumImport.userId, user.id),
                                sql`expires_at>now()`,
                            ),
                        )
                        .orderBy(
                            sql`imported IS NULL DESC`,
                            desc(albumImport.createdAt),
                        )
                        .limit(40);
                    return { expiresAt: key?.expiresAt ?? null, drafts };
                },
                { auth: true },
            )
            .post("/token", ({ user }) => issueToken(user.id), { auth: true })
            .delete(
                "/token",
                async ({ user }) => {
                    await db
                        .delete(importToken)
                        .where(eq(importToken.userId, user.id));
                    return { revoked: true };
                },
                { auth: true },
            )
            .get(
                "/:id",
                async ({ user, params, status }) =>
                    (await preview(user.id, params.id)) ?? status(404),
                { auth: true, params },
            )
            .get(
                "/match/:id",
                async ({ user, params, status }) => {
                    const album = await resolveAlbum(params.id);
                    if (!album) return status(404);
                    return (
                        (await matches(user.id, [album.id])).find(
                            (r) => r.id === album.id,
                        ) ?? status(404)
                    );
                },
                { auth: true, params },
            )
            .post(
                "/:id/apply",
                async ({ user, params, body, status }) =>
                    (await applyImport(user.id, params.id, body.picks)) ??
                    status(409, {
                        error: "The library or draft changed. Review it again.",
                    }),
                {
                    auth: true,
                    params,
                    body: t.Object({
                        picks: t.Array(
                            t.Object({
                                index: t.Integer({ minimum: 0, maximum: 199 }),
                                id: uuid,
                                previous: t.Nullable(
                                    t.Integer({ minimum: 0, maximum: 100 }),
                                ),
                                replace: t.Boolean(),
                            }),
                            { minItems: 1, maxItems: 200 },
                        ),
                    }),
                },
            )
            .delete(
                "/:id",
                async ({ user, params, status }) => {
                    const removed = await db
                        .delete(albumImport)
                        .where(
                            and(
                                owned(user.id, params.id),
                                sql`imported IS NULL`,
                            ),
                        )
                        .returning({ id: albumImport.id });
                    return removed.length ? { removed: true } : status(404);
                },
                { auth: true, params },
            ),
    );

import {
    challenge,
    codexId,
    metadata,
    protectedResource,
    issuer,
    resource,
    consent,
    register,
    exchange,
    revoke,
} from "./oauth";
import { Elysia, t } from "elysia";
import { albumImport, importGrant, db, eq, sql, and, desc } from "@melolist/db";
import { authPlugin } from "../../lib/auth-plugin";
import { resolveAlbum } from "../catalog/hybrid";
import { handleMcp, purgeExpired } from "./mcp";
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
            request.headers.get("origin") !== issuer
        )
            return status(403);
    })
    .post("/mcp", ({ request }) => handleMcp(request), { parse: "none" })
    .get("/mcp", ({ set, status, request }) => {
        if (request.headers.has("authorization")) return status(405);
        set.headers["WWW-Authenticate"] = challenge;
        return status(401);
    })
    .get("/.well-known/oauth-protected-resource/mcp", () => protectedResource)
    .get("/.well-known/oauth-protected-resource", () => protectedResource)
    .get("/.well-known/oauth-authorization-server", () => metadata)
    .post("/oauth/register", ({ body, status }) => {
        const details = register(body);
        return details
            ? status(201, details)
            : status(400, { error: "invalid_client_metadata" });
    })
    .post("/oauth/token", ({ request }) => exchange(request), { parse: "none" })
    .post("/oauth/revoke", ({ request }) => revoke(request), { parse: "none" })
    .post(
        "/users/me/imports/consent",
        async ({ body, user, status, request }) => {
            if (
                request.headers.get("origin") !== issuer ||
                (body.action !== "preview" && body.account !== user.id)
            )
                return status(403);
            try {
                const reply = await consent(user.id, body.query, body.action);
                if (!reply)
                    return status(400, {
                        error: "Invalid authorization request",
                    });
                return {
                    ...reply,
                    account: user.id,
                    handle: user.username ?? user.name,
                };
            } catch {
                return status(503, {
                    error: "Could not verify this connection",
                });
            }
        },
        {
            auth: true,
            body: t.Object({
                query: t.String({ maxLength: 8192 }),
                account: t.Optional(t.String()),
                action: t.Union([
                    t.Literal("preview"),
                    t.Literal("allow"),
                    t.Literal("deny"),
                ]),
            }),
        },
    )
    .group("/users/me/imports", (api) =>
        api
            .get(
                "/",
                async ({ user }) => {
                    const connections = await db
                        .selectDistinct({
                            native: sql<boolean>`${importGrant.client}=${codexId}`,
                        })
                        .from(importGrant)
                        .where(
                            and(
                                eq(importGrant.userId, user.id),
                                eq(importGrant.resource, resource),
                                sql`access IS NOT NULL AND expires_at>now()`,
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
                    return {
                        connected: connections.some((c) => !c.native),
                        codexConnected: connections.some((c) => c.native),
                        resource,
                        drafts,
                    };
                },
                { auth: true },
            )
            .delete(
                "/connection",
                async ({ user, query }) => {
                    await db
                        .delete(importGrant)
                        .where(
                            and(
                                eq(importGrant.userId, user.id),
                                query.client === "Codex"
                                    ? eq(importGrant.client, codexId)
                                    : sql`${importGrant.client} <> ${codexId}`,
                            ),
                        );
                    return { revoked: true };
                },
                {
                    auth: true,
                    query: t.Object({
                        client: t.Optional(
                            t.Union([t.Literal("Codex"), t.Literal("ChatGPT")]),
                        ),
                    }),
                },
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

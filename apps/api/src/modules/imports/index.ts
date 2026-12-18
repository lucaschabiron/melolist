import {
    challenge,
    metadata,
    protectedResource,
    issuer,
    resource,
    consent,
    register,
    exchange,
    revoke,
} from "./oauth";
import { identity } from "./clients";
import { Elysia, t } from "elysia";
import { albumImport, importGrant, db, eq, sql, and, desc } from "@melolist/db";
import { authPlugin } from "../../lib/auth-plugin";
import { resolveAlbum } from "../catalog/hybrid";
import { handleMcp, purgeExpired } from "./mcp";
import { albumDuelStatus } from "../rankings/store";
import { appliedBatch, applyImport, matches, owned, preview } from "./store";

// Limit unauthenticated registration writes per process.
let windowStart = Date.now(),
    registrations = 0;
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
    .post("/oauth/register", async ({ body, status }) => {
        if (Date.now() - windowStart > 60000) {
            windowStart = Date.now();
            registrations = 0;
        }
        if (++registrations > 120)
            return status(429, { error: "temporarily_unavailable" });
        const details = await register(body);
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
                    const drafts = await db
                        .select({
                            id: albumImport.id,
                            source: albumImport.source,
                            count: albumImport.count,
                            imported: albumImport.imported,
                            hasBatch: sql<boolean>`cardinality(${albumImport.albumIds}) > 0`,
                            skipSummary: albumImport.skipSummary,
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
                        resource,
                        drafts,
                    };
                },
                { auth: true },
            )
            .get(
                "/connections",
                async ({ user }) => {
                    const grants = await db
                        .select({
                            id: importGrant.id,
                            client: importGrant.client,
                            callback: importGrant.callback,
                            name: importGrant.clientName,
                            connectedAt: importGrant.connectedAt,
                            expiresAt: importGrant.expiresAt,
                        })
                        .from(importGrant)
                        .where(
                            and(
                                eq(importGrant.userId, user.id),
                                eq(importGrant.resource, resource),
                                sql`access IS NOT NULL AND expires_at>now()`,
                            ),
                        )
                        .orderBy(desc(importGrant.connectedAt));
                    return {
                        resource,
                        connections: grants.map(
                            ({ client, callback, name, ...grant }) => ({
                                ...grant,
                                ...identity(client, callback, name),
                            }),
                        ),
                    };
                },
                { auth: true },
            )
            .delete(
                "/connections/:id",
                async ({ user, params, status }) => {
                    const removed = await db
                        .delete(importGrant)
                        .where(
                            and(
                                eq(importGrant.id, params.id),
                                eq(importGrant.userId, user.id),
                                eq(importGrant.resource, resource),
                            ),
                        )
                        .returning({ id: importGrant.id });
                    return removed.length ? { revoked: true } : status(404);
                },
                { auth: true, params },
            )
            .get(
                "/:id/batch",
                async ({ user, params, status }) => {
                    const albums = await appliedBatch(user.id, params.id);
                    if (!albums) return status(404);
                    const { eligible } = await albumDuelStatus(user.id);
                    return { albums, eligible };
                },
                { auth: true, params },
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
                    (await applyImport(
                        user.id,
                        params.id,
                        body.picks,
                        body.revision,
                        body.skipped,
                    )) ??
                    status(409, {
                        error: "The library or draft changed. Review it again.",
                    }),
                {
                    auth: true,
                    params,
                    body: t.Object({
                        revision: t.Optional(t.Integer({ minimum: 0 })),
                        skipped: t.Optional(
                            t.Array(t.String({ maxLength: 20 }), {
                                maxItems: 200,
                            }),
                        ),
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

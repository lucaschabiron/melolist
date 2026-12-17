import { createHash, randomBytes } from "node:crypto";
import { and, db, eq, importGrant, or, sql, usedRefresh } from "@melolist/db";
import { z } from "zod";

// One public resource, one permission. Never derive the issuer from Host or
// forwarded headers, including when Next forwards requests to the private API.
export const issuer = new URL(process.env.APP_URL ?? "http://localhost:3001")
    .origin;
export const resource = issuer + "/mcp";
export const scope = "albums:import";
export const metadataUrl = issuer + "/.well-known/oauth-protected-resource/mcp";
export const challenge = `Bearer resource_metadata="${metadataUrl}", scope="${scope}"`;
export const protectedResource = {
    resource,
    resource_name: "MeloList imports",
    authorization_servers: [issuer],
    scopes_supported: [scope],
    bearer_methods_supported: ["header"],
};
export const metadata = {
    issuer,
    authorization_endpoint: issuer + "/connect/chatgpt",
    token_endpoint: issuer + "/oauth/token",
    revocation_endpoint: issuer + "/oauth/revoke",
    registration_endpoint: issuer + "/oauth/register",
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [scope],
    authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: true,
};
export const digest = (value: string) =>
    createHash("sha256").update(value).digest("base64url");
const random = () => randomBytes(32).toString("base64url");
const stableRedirect = "https://chatgpt.com/connector_platform_oauth_redirect";
const stableId = "https://chatgpt.com/oauth/client.json";
export const codexId = "https://chatgpt.com/oauth/codex/client.json";

// RFC 8252 §7.3. Only the port can vary on the two loopback callbacks
// published by Codex. Validate the literal URI before any URL normalization.
function nativeRedirect(callback: string) {
    const match =
        /^http:\/\/(127\.0\.0\.1|localhost)(?::([1-9]\d{0,4}))?\/callback$/.exec(
            callback,
        );
    if (!match || Number(match[2]) > 65535) return null;
    return "http://" + match[1] + "/callback";
}

// Only ChatGPT's published HTTPS callbacks are eligible. No generic URL
// resolution, wildcard subdomains, query strings or user-supplied redirects.
function chatgptId(callback: string) {
    if (callback === stableRedirect) return stableId;
    const id =
        /^https:\/\/chatgpt\.com\/connector\/oauth\/([a-zA-Z0-9_-]{1,160})$/.exec(
            callback,
        )?.[1];
    return id && id !== "codex"
        ? "https://chatgpt.com/oauth/" + id + "/client.json"
        : null;
}
const publicId = (callback: string) => "chatgpt-" + digest(callback);

const registration = z.object({
    redirect_uris: z.array(z.string().max(300)).length(1),
    token_endpoint_auth_method: z.literal("none").optional(),
    grant_types: z
        .array(z.enum(["authorization_code", "refresh_token"]))
        .optional(),
    response_types: z.array(z.literal("code")).optional(),
});
export function register(body: unknown) {
    const parsed = registration.safeParse(body);
    if (!parsed.success) return null;
    const redirect = parsed.data.redirect_uris[0]!;
    if (!chatgptId(redirect)) return null;
    // Public clients require PKCE. The identifier binds the exact callback and
    // carries no secret, so repeated registration does not allocate database rows.
    return {
        client_id: publicId(redirect),
        client_name: "ChatGPT",
        redirect_uris: [redirect],
        token_endpoint_auth_method: "none",
        grant_types: metadata.grant_types_supported,
        response_types: ["code"],
        scope,
    };
}
const documentSchema = z.object({
    application_type: z.string().optional(),
    client_id: z.string(),
    redirect_uris: z.array(z.string()),
    token_endpoint_auth_methods_supported: z.array(z.string()).optional(),
    token_endpoint_auth_method: z.string().optional(),
});
async function validClient(client: string, callback: string) {
    const native = client === codexId;
    const registered = native ? nativeRedirect(callback) : callback;
    const expected = native ? codexId : chatgptId(callback);
    if (!expected || !registered) return false;
    if (!native && client === publicId(callback)) return true;
    if (client !== expected) return false;
    // Fetch only the exact allowlisted document. ChatGPT publishes a plural
    // field alongside the older, more restrictive, singular declaration.
    const response = await fetch(expected, {
        redirect: "error",
        signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error("Client metadata unavailable");
    const doc = documentSchema.parse(await response.json());
    const methods = doc.token_endpoint_auth_methods_supported ?? [
        doc.token_endpoint_auth_method,
    ];
    return (
        doc.client_id === expected &&
        (!native || doc.application_type === "native") &&
        doc.redirect_uris.includes(registered) &&
        methods.includes("none")
    );
}

function params(raw: string) {
    const p = new URLSearchParams(raw);
    if ([...p.keys()].some((k) => p.getAll(k).length !== 1)) return null;
    return p;
}
export async function consent(
    userId: string,
    raw: string,
    decision: "preview" | "allow" | "deny",
) {
    const p = params(raw);
    if (
        !p ||
        p.get("response_type") !== "code" ||
        p.get("code_challenge_method") !== "S256" ||
        p.get("resource") !== resource ||
        (p.get("scope") ?? scope) !== scope
    )
        return null;
    const verifierHash = p.get("code_challenge") ?? "",
        client = p.get("client_id") ?? "",
        callback = p.get("redirect_uri") ?? "",
        state = p.get("state");
    if (
        !/^[A-Za-z0-9_-]{43}$/.test(verifierHash) ||
        !state ||
        state.length > 2048 ||
        !(await validClient(client, callback))
    )
        return null;
    // Use the original URI (including the port) for both the browser redirect
    // and the authorization code binding. Never return the portless template.
    if (decision === "preview")
        return {
            ready: true,
            client: client === codexId ? "Codex" : "ChatGPT",
        };
    const redirect = new URL(callback);
    redirect.searchParams.set("state", state);
    redirect.searchParams.set("iss", issuer);
    if (decision === "deny")
        redirect.searchParams.set("error", "access_denied");
    else {
        const code = random();
        await db.insert(importGrant).values({
            userId,
            client,
            callback,
            resource,
            challenge: verifierHash,
            code: digest(code),
            expiresAt: new Date(Date.now() + 300000),
        });
        redirect.searchParams.set("code", code);
    }
    return { redirect: redirect.href };
}
export const activeAccess = (hash: string) =>
    and(
        eq(importGrant.access, hash),
        eq(importGrant.resource, resource),
        sql`access_until>now() AND expires_at>now()`,
    );

function error(reason: string) {
    return Response.json(
        { error: reason },
        { status: 400, headers: { "Cache-Control": "no-store" } },
    );
}
const form = async (request: Request) => {
    if (
        request.headers.get("content-type")?.split(";")[0]?.trim() !==
        "application/x-www-form-urlencoded"
    )
        return null;
    const raw = await request.text();
    return raw.length <= 8192 ? params(raw) : null;
};
export async function exchange(request: Request) {
    const p = await form(request);
    if (!p || !p.get("client_id")) return error("invalid_request");
    const client = p.get("client_id")!;
    const refresh = p.get("grant_type") === "refresh_token";
    if (!refresh && p.get("grant_type") !== "authorization_code")
        return error("unsupported_grant_type");
    if ((p.get("resource") ?? (refresh ? resource : null)) !== resource)
        return error("invalid_target");
    if ((p.get("scope") ?? scope) !== scope) return error("invalid_scope");
    const secret = p.get(refresh ? "refresh_token" : "code");
    if (!secret) return error("invalid_request");
    const hash = digest(secret),
        verifier = p.get("code_verifier") ?? "";
    return db.transaction(async (tx) => {
        const [grant] = await tx
            .select()
            .from(importGrant)
            .where(
                and(
                    eq(importGrant.client, client),
                    eq(importGrant.resource, resource),
                    eq(refresh ? importGrant.refresh : importGrant.code, hash),
                    sql`expires_at>now()`,
                ),
            )
            .for("update");
        if (!grant) {
            if (refresh) {
                // A previously rotated credential was replayed. End this grant only.
                const [prior] = await tx
                    .select()
                    .from(usedRefresh)
                    .where(eq(usedRefresh.digest, hash));
                if (prior)
                    await tx
                        .delete(importGrant)
                        .where(
                            and(
                                eq(importGrant.id, prior.grantId),
                                eq(importGrant.client, client),
                            ),
                        );
            }
            return error("invalid_grant");
        }
        if (!refresh) {
            if (
                p.get("redirect_uri") !== grant.callback ||
                !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
                digest(verifier) !== grant.challenge
            )
                return error("invalid_grant");
            if (grant.access) {
                await tx
                    .delete(importGrant)
                    .where(eq(importGrant.id, grant.id));
                return error("invalid_grant");
            }
        } else
            await tx
                .insert(usedRefresh)
                .values({ digest: hash, grantId: grant.id });
        const access = random(),
            next = random(),
            expires = 3600;
        await tx
            .update(importGrant)
            .set({
                access: digest(access),
                accessUntil: new Date(Date.now() + expires * 1000),
                refresh: digest(next),
                expiresAt: new Date(Date.now() + 30 * 86400000),
            })
            .where(eq(importGrant.id, grant.id));
        return Response.json(
            {
                access_token: access,
                token_type: "Bearer",
                expires_in: expires,
                refresh_token: next,
                scope,
                resource,
            },
            { headers: { "Cache-Control": "no-store", Pragma: "no-cache" } },
        );
    });
}
export async function revoke(request: Request) {
    const p = await form(request);
    if (!p?.get("token") || !p.get("client_id"))
        return error("invalid_request");
    const hash = digest(p.get("token")!);
    await db
        .delete(importGrant)
        .where(
            and(
                eq(importGrant.client, p.get("client_id")!),
                or(eq(importGrant.access, hash), eq(importGrant.refresh, hash)),
            ),
        );
    return new Response(null, { status: 200 });
}

import {
    authenticateClient,
    digest,
    methods,
    random,
    resolveClient,
    scope,
} from "./clients";
export { digest, register, scope } from "./clients";
import {
    preview,
    and,
    db,
    eq,
    importGrant,
    or,
    sql,
    usedRefresh,
} from "@melolist/db";

// One public resource, one permission. Never derive the issuer from Host or
// forwarded headers, including when Next forwards requests to the private API.
export const issuer = new URL(
    preview ?? process.env.APP_URL ?? "http://localhost:3001",
).origin;
export const resource = issuer + "/mcp";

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
    authorization_endpoint: issuer + "/connect/mcp",
    token_endpoint: issuer + "/oauth/token",
    revocation_endpoint: issuer + "/oauth/revoke",
    registration_endpoint: issuer + "/oauth/register",
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: methods,
    revocation_endpoint_auth_methods_supported: methods,
    scopes_supported: [scope],
    authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: true,
};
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
        (p.get("resource") ?? resource) !== resource ||
        (p.get("scope") ?? scope) !== scope
    )
        return null;
    const verifierHash = p.get("code_challenge") ?? "",
        client = p.get("client_id") ?? "",
        callback = p.get("redirect_uri") ?? "",
        state = p.get("state");
    if (
        !/^[A-Za-z0-9_-]{43}$/.test(verifierHash) ||
        (state !== null && (!state || state.length > 2048)) ||
        !client
    )
        return null;
    const app = await resolveClient(client, callback);
    if (!app) return null;
    if (decision === "preview") return { ready: true, ...app };
    const redirect = new URL(callback);
    // PKCE is mandatory. Some SDKs omit the optional state parameter.
    if (state !== null) redirect.searchParams.set("state", state);
    redirect.searchParams.set("iss", issuer);
    if (decision === "deny")
        redirect.searchParams.set("error", "access_denied");
    else {
        const code = random();
        await db.insert(importGrant).values({
            userId,
            client,
            callback,
            clientName: app.client,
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
    if (!p || (!p.has("client_id") && !request.headers.has("authorization")))
        return error("invalid_request");
    const client = await authenticateClient(p, request);
    if (!client) return error("invalid_client");
    const refresh = p.get("grant_type") === "refresh_token";
    if (!refresh && p.get("grant_type") !== "authorization_code")
        return error("unsupported_grant_type");
    if ((p.get("resource") ?? resource) !== resource)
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
                connectedAt: refresh ? grant.connectedAt : new Date(),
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
    if (!p?.get("token")) return error("invalid_request");
    const client = await authenticateClient(p, request);
    if (!client) return error("invalid_client");
    const hash = digest(p.get("token")!);
    await db
        .delete(importGrant)
        .where(
            and(
                eq(importGrant.client, client),
                or(eq(importGrant.access, hash), eq(importGrant.refresh, hash)),
            ),
        );
    return new Response(null, { status: 200 });
}

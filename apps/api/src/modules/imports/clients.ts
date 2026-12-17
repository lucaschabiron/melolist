import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { db, eq, importClient } from "@melolist/db";
import ipaddr from "ipaddr.js";
import { z } from "zod";

export const digest = (value: string) =>
    createHash("sha256").update(value).digest("base64url");
export const random = () => randomBytes(32).toString("base64url");
export const scope = "albums:import";
export const methods = [
    "none",
    "client_secret_post",
    "client_secret_basic",
] as const;
const loopback =
    /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::([1-9]\d{0,4}))?(\/[^#]*)?$/;
const clientName = z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[^\p{Cc}\p{Cf}]+$/u);

function webUrl(raw: string) {
    if (
        !raw.startsWith("https://") ||
        /[\s\\#*\p{Cc}]/u.test(raw) ||
        !URL.canParse(raw)
    )
        return null;
    const url = new URL(raw);
    if (
        !url.hostname.includes(".") ||
        url.username ||
        url.password ||
        ipaddr.isValid(url.hostname) ||
        raw.slice(8).split(/[/?]/, 1)[0]?.includes("@")
    )
        return null;
    return url;
}
export function validCallback(raw: string) {
    if (raw.length > 2048 || /[\s\\#*\p{Cc}]/u.test(raw)) return false;
    const local = loopback.exec(raw);
    if (!local && !webUrl(raw)) return false;
    if (!URL.canParse(raw)) return false;
    const url = new URL(raw);
    return !["code", "state", "iss", "error"].some((k) =>
        url.searchParams.has(k),
    );
}
// RFC 8252 allows only the loopback port to vary during authorization.
// Redemption still checks the exact original URI.
function matches(callback: string, registered: string) {
    if (callback === registered) return true;
    const a = loopback.exec(callback),
        b = loopback.exec(registered);
    return (
        !!a &&
        !!b &&
        validCallback(registered) &&
        a[1] === b[1] &&
        a[3] === b[3]
    );
}
const registration = z.object({
    client_name: clientName.optional(),
    redirect_uris: z.array(z.string().refine(validCallback)).min(1).max(10),
    token_endpoint_auth_method: z.enum(methods).default("none"),
    grant_types: z
        .array(z.enum(["authorization_code", "refresh_token"]))
        .max(2)
        .refine((g) => g.includes("authorization_code"))
        .optional(),
    response_types: z.array(z.literal("code")).length(1).optional(),
    scope: z.literal(scope).optional(),
});
export async function register(body: unknown) {
    const parsed = registration.safeParse(body);
    if (!parsed.success) return null;
    const {
        client_name,
        redirect_uris,
        token_endpoint_auth_method: method,
    } = parsed.data;
    const id = "mlc_" + random();
    const secret = method === "none" ? null : random();
    await db
        .insert(importClient)
        .values({
            id,
            name: client_name,
            callbacks: redirect_uris,
            method,
            secretHash: secret && digest(secret),
        });
    return {
        client_id: id,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name,
        ...(secret && { client_secret: secret, client_secret_expires_at: 0 }),
        redirect_uris,
        token_endpoint_auth_method: method,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        scope,
    };
}

const documentSchema = z.object({
    client_id: z.string(),
    client_name: clientName.optional(),
    redirect_uris: z.array(z.string()).min(1),
    token_endpoint_auth_methods_supported: z.array(z.string()).optional(),
    token_endpoint_auth_method: z.string().optional(),
    grant_types: z.array(z.string()).optional(),
    response_types: z.array(z.string()).optional(),
});

export function publicAddress(address: string) {
    const ip = ipaddr.parse(address);
    return (
        ip.range() === "unicast" &&
        (ip.kind() === "ipv4" || /^[23]/.test(ip.toNormalizedString()))
    );
}

async function metadataDocument(client: string) {
    const url = webUrl(client);
    if (
        !url ||
        url.port ||
        url.pathname === "/" ||
        client.length > 2048 ||
        /\.(localhost|internal|local|test|invalid)\.?$/i.test(url.hostname)
    )
        return null;
    const signal = AbortSignal.timeout(6000);
    const addresses = await Bun.dns.lookup(url.hostname);
    if (!addresses.length || !addresses.every((a) => publicAddress(a.address)))
        return null;
    // Pin the validated address to avoid DNS rebinding. Preserve the original
    // hostname for HTTP, TLS SNI and certificate verification. Never follow redirects.
    const ip = addresses.find((a) => a.family === 4) ?? addresses[0]!;
    const host = url.hostname;
    url.hostname = ip.family === 4 ? ip.address : "[" + ip.address + "]";
    const response = await fetch(url, {
        headers: { Host: host, Accept: "application/json" },
        tls: { serverName: host, rejectUnauthorized: true },
        redirect: "error",
        signal,
        keepalive: false,
    });
    if (
        !response.ok ||
        !response.body ||
        !/^application\/(?:[\w.+-]+\+)?json\b/i.test(
            response.headers.get("content-type") ?? "",
        )
    ) {
        await response.body?.cancel();
        return null;
    }
    const reader = response.body.getReader(),
        chunks: Uint8Array[] = [];
    let size = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 65536) return null;
            chunks.push(value);
        }
    } finally {
        await reader.cancel();
    }
    const doc = documentSchema.safeParse(
        JSON.parse(Buffer.concat(chunks).toString()),
    );
    if (!doc.success || doc.data.client_id !== client) return null;
    const data = doc.data;
    if (
        !(
            data.token_endpoint_auth_methods_supported ?? [
                data.token_endpoint_auth_method ?? "none",
            ]
        ).includes("none") ||
        (data.grant_types &&
            !data.grant_types.includes("authorization_code")) ||
        (data.response_types && !data.response_types.includes("code"))
    )
        return null;
    return data;
}

export function identity(
    client: string,
    callback: string,
    name: string | null | undefined,
) {
    const local = loopback.test(callback);
    const publisher = client.startsWith("https://")
        ? new URL(client).hostname
        : null;
    const destination = new URL(callback).host;
    return {
        client: name ?? publisher ?? (local ? "Local app" : destination),
        publisher,
        destination,
        local,
    };
}
export async function resolveClient(client: string, callback: string) {
    if (!validCallback(callback)) return null;
    if (client.startsWith("mlc_")) {
        const [item] = await db
            .select({
                name: importClient.name,
                callbacks: importClient.callbacks,
            })
            .from(importClient)
            .where(eq(importClient.id, client));
        if (!item?.callbacks.some((c) => matches(callback, c))) return null;
        return identity(client, callback, item.name);
    }
    // Previously issued stateless IDs remain bound to their original callback.
    if (
        client === "chatgpt-" + digest(callback) &&
        /^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[a-zA-Z0-9_-]{1,160})$/.test(
            callback,
        )
    )
        return identity(client, callback, "ChatGPT");
    const doc = await metadataDocument(client);
    if (!doc?.redirect_uris.some((c) => matches(callback, c))) return null;
    return identity(client, callback, doc.client_name);
}

export async function authenticateClient(p: URLSearchParams, request: Request) {
    const auth = request.headers.get("authorization");
    let id = p.get("client_id"),
        secret = p.get("client_secret");
    if (auth !== null) {
        if (!/^Basic [a-z0-9+/]+=*$/i.test(auth) || secret !== null)
            return null;
        const [basicId, password, ...extra] = Buffer.from(
            auth.slice(6),
            "base64",
        )
            .toString()
            .split(":");
        if (
            !basicId ||
            !password ||
            extra.length ||
            (id !== null && id !== basicId)
        )
            return null;
        id = basicId;
        secret = password;
    }
    if (!id) return null;
    if (!id.startsWith("mlc_")) return secret === null ? id : null;
    const [item] = await db
        .select({ method: importClient.method, hash: importClient.secretHash })
        .from(importClient)
        .where(eq(importClient.id, id));
    if (!item) return null;
    if (item.method === "none") return secret === null ? id : null;
    if (
        !item.hash ||
        !secret ||
        item.method !== (auth ? "client_secret_basic" : "client_secret_post")
    )
        return null;
    return timingSafeEqual(Buffer.from(item.hash), Buffer.from(digest(secret)))
        ? id
        : null;
}

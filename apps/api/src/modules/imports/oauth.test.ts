import { test, expect, spyOn } from "bun:test";
import { db, sql } from "@melolist/db";
import {
    consent,
    digest,
    exchange,
    issuer,
    register,
    resource,
    revoke,
    scope,
} from "./oauth";
import { publicAddress, validCallback } from "./clients";
import { handleMcp } from "./mcp";
import { randomBytes } from "node:crypto";

const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const client = "chatgpt-" + digest(callback);
const codexId = "https://chatgpt.com/oauth/codex/client.json";
const verifier = randomBytes(32).toString("base64url");
const request = {
    response_type: "code",
    client_id: client,
    redirect_uri: callback,
    scope,
    resource,
    state: "example state +",
    code_challenge_method: "S256",
    code_challenge: digest(verifier),
};
const form = (data: Record<string, string>) =>
    new Request(issuer + "/oauth/token", {
        method: "POST",
        body: new URLSearchParams({ client_id: client, resource, ...data }),
    });
const rpc = (
    access: string,
    call?: { name: string; arguments: Record<string, unknown> },
) =>
    handleMcp(
        new Request(resource, {
            method: "POST",
            headers: {
                authorization: "Bearer " + access,
                accept: "application/json, text/event-stream",
                "content-type": "application/json",
            },
            body: JSON.stringify({
                jsonrpc: "2.0",
                id: 1,
                method: call ? "tools/call" : "tools/list",
                params: call ?? {},
            }),
        }),
    );
test("legacy IDs require exact callbacks, PKCE S256 and the import resource can reach consent", async () => {
    for (const url of [
        "http://example.test/",
        "https://user:pass@example.org/oauth",
        callback + "?code=test",
        callback + "#x",
    ]) {
        expect(await register({ redirect_uris: [url] })).toBeNull();
    }
    for (const change of [
        { resource: issuer + "/users" },
        { scope: "library" },
        { code_challenge_method: "plain" },
        { redirect_uri: callback + "?next=x" },
        { client_id: "https://other.example.test/client.json" },
        { state: "" },
    ]) {
        expect(
            await consent(
                "test",
                new URLSearchParams({ ...request, ...change }).toString(),
                "preview",
            ),
        ).toBeNull();
    }
    const query = new URLSearchParams(request).toString();
    expect(await consent("test", query + "&state=extra", "preview")).toBeNull();
    const minimal = new URLSearchParams(query);
    for (const k of ["state", "resource", "scope"]) minimal.delete(k);
    const noState = await consent("test", minimal.toString(), "deny");
    expect(new URL(noState!.redirect!).searchParams.has("state")).toBeFalse();
    const denied = await consent("test", query, "deny");
    const redirect = new URL(denied!.redirect!);
    expect(redirect.searchParams.get("iss")).toBe(issuer);
    expect(redirect.searchParams.get("state")).toBe(request.state);
    expect(redirect.searchParams.get("error")).toBe("access_denied");
    expect(redirect.searchParams.has("code")).toBeFalse();
    const response = await rpc("mli_" + "a".repeat(43));
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain(
        "/.well-known/oauth-protected-resource/mcp",
    );
});

const nativeQuery = (redirect_uri: string, client_id = codexId) =>
    new URLSearchParams({ ...request, client_id, redirect_uri }).toString();
const nativeMetadata = () =>
    Response.json({
        client_name: "Codex",
        client_id: codexId,
        application_type: "native",
        redirect_uris: [
            "http://127.0.0.1/callback",
            "http://localhost/callback",
        ],
        token_endpoint_auth_method: "none",
    });
const fakeFetch = Object.assign(async () => nativeMetadata(), {
    preconnect: fetch.preconnect,
});
test("Codex CIMD allows only native loopback callbacks and preserves the exact port", async () => {
    const dns = spyOn(Bun.dns, "lookup").mockResolvedValue([
        { address: "1.1.1.1", family: 4, ttl: 60 },
    ]);
    const fetchClient = spyOn(globalThis, "fetch").mockImplementation(
        fakeFetch,
    );
    try {
        for (const uri of [
            "http://127.0.0.1:53102/callback",
            "http://localhost:41702/callback",
        ]) {
            const raw = nativeQuery(uri);
            expect(await consent("test", raw, "preview")).toEqual({
                ready: true,
                client: "Codex",
                publisher: "chatgpt.com",
                destination: new URL(uri).host,
                local: true,
            });
            const denied = await consent("test", raw, "deny");
            expect(denied?.redirect?.startsWith(uri + "?")).toBe(true);
            expect(
                await consent("test", nativeQuery(uri, client), "preview"),
            ).toBeNull();
            expect(validCallback(uri)).toBeTrue();
        }
        expect(fetchClient).toHaveBeenCalledTimes(4);
        expect(
            fetchClient.mock.calls.every(
                ([url, opts]) =>
                    new URL(String(url)).hostname === "1.1.1.1" &&
                    new Headers(opts?.headers).get("host") === "chatgpt.com" &&
                    opts?.redirect === "error",
            ),
        ).toBe(true);
        for (const uri of [
            callback,
            "http://127.0.0.2:5555/callback",
            "http://localhost.example.com/callback",
            "http://127.0.0.1:65536/callback",
            "http://localhost:0/callback",
            "http://localhost:5555/callback?next=x",
            "http://localhost:5555/other",
            "http://localhost:5555/callback#fragment",
            "http://localhost@localhost:5555/callback",
        ]) {
            expect(
                await consent("test", nativeQuery(uri), "preview"),
            ).toBeNull();
        }
    } finally {
        fetchClient.mockRestore();
        dns.mockRestore();
    }
});

const url = process.env.TEST_DATABASE_URL;
const isolated =
    !!url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
type Credentials = { access_token: string; refresh_token: string };
test.skipIf(!isolated)(
    "authorization codes are bound and single use, refresh rotates, replay and revocation cut access",
    async () => {
        const id = crypto.randomUUID();
        const authorize = async () => {
            const grant = await consent(
                id,
                new URLSearchParams(request).toString(),
                "allow",
            );
            const redirect = new URL(grant!.redirect!);
            expect(redirect.searchParams.get("iss")).toBe(issuer);
            const code = redirect.searchParams.get("code")!;
            return {
                grant_type: "authorization_code",
                code,
                code_verifier: verifier,
                redirect_uri: callback,
            };
        };
        const issue = async (data: Record<string, string>) => {
            const response = await exchange(form(data));
            expect(response.status).toBe(200);
            expect(response.headers.get("cache-control")).toBe("no-store");
            return (await response.json()) as Credentials;
        };
        try {
            await db.execute(sql`INSERT INTO "user"(id,name,email,email_verified,created_at,updated_at)
 VALUES(${id},'Test',${id + "@example.test"},true,now(),now())`);
            const code = await authorize();
            const invalid: Record<string, string>[] = [
                { code_verifier: "b".repeat(43) },
                { resource: issuer },
                { client_id: "another" },
                { redirect_uri: callback + "?" },
            ];
            for (const changes of invalid)
                expect(
                    (await exchange(form({ ...code, ...changes }))).status,
                ).toBe(400);
            const one = await issue(code);
            const listing = (await (await rpc(one.access_token)).json()) as {
                result: { tools: { name: string }[] };
            };
            expect(listing.result.tools.map((t) => t.name)).toEqual([
                "prepare_album_import",
                "reconcile_album_import",
                "album_import_status",
            ]);
            expect((await exchange(form(code))).status).toBe(400);
            expect((await rpc(one.access_token)).status).toBe(401);
            const two = await issue(await authorize());
            const refresh = {
                grant_type: "refresh_token",
                refresh_token: two.refresh_token,
            };
            const rotated = await issue(refresh);
            expect((await rpc(two.access_token)).status).toBe(401);
            expect((await rpc(rotated.access_token)).status).toBe(200);
            expect((await exchange(form(refresh))).status).toBe(400);
            expect((await rpc(rotated.access_token)).status).toBe(401);
            const three = await issue(await authorize());
            expect(
                (await revoke(form({ token: three.refresh_token }))).status,
            ).toBe(200);
            expect((await rpc(three.access_token)).status).toBe(401);
        } finally {
            await db.execute(sql`DELETE FROM "user" WHERE id=${id}`);
        }
    },
);

test.skipIf(!isolated)(
    "Codex must redeem its code with the same loopback port",
    async () => {
        const uid = crypto.randomUUID(),
            redirect_uri = "http://127.0.0.1:55104/callback";
        const dns = spyOn(Bun.dns, "lookup").mockResolvedValue([
            { address: "1.1.1.1", family: 4, ttl: 60 },
        ]);
        const fetchClient = spyOn(globalThis, "fetch").mockImplementation(
            fakeFetch,
        );
        try {
            await db.execute(sql`INSERT INTO "user"(id,name,email,email_verified,created_at,updated_at)
 VALUES(${uid},'Test',${uid + "@example.test"},true,now(),now())`);
            const approval = await consent(
                uid,
                nativeQuery(redirect_uri),
                "allow",
            );
            const redirect = new URL(approval!.redirect!);
            expect(redirect.origin + redirect.pathname).toBe(redirect_uri);
            const data = {
                client_id: codexId,
                grant_type: "authorization_code",
                code: redirect.searchParams.get("code")!,
                code_verifier: verifier,
                redirect_uri,
            };
            expect(
                (
                    await exchange(
                        form({
                            ...data,
                            redirect_uri: "http://127.0.0.1:55105/callback",
                        }),
                    )
                ).status,
            ).toBe(400);
            expect((await exchange(form(data))).status).toBe(200);
        } finally {
            fetchClient.mockRestore();
            dns.mockRestore();
            await db.execute(sql`DELETE FROM "user" WHERE id=${uid}`);
        }
    },
);

test("CIMD verifies a public document, the client ID and the exact callback, regardless of provider", async () => {
    const source = "https://music.example.org/mcp/client.json";
    const remote = "https://tools.example.org/return?version=1";
    const dns = spyOn(Bun.dns, "lookup").mockResolvedValue([
        { address: "1.1.1.1", family: 4, ttl: 60 },
    ]);
    const network = spyOn(globalThis, "fetch").mockImplementation(
        Object.assign(
            async () =>
                Response.json({
                    client_id: source,
                    client_name: "Record player",
                    redirect_uris: [remote],
                    token_endpoint_auth_method: "none",
                }),
            { preconnect: fetch.preconnect },
        ),
    );
    try {
        expect(
            await consent("test", nativeQuery(remote, source), "preview"),
        ).toMatchObject({
            client: "Record player",
            destination: "tools.example.org",
            publisher: "music.example.org",
            local: false,
        });
        for (const [client, uri] of [
            [source, remote + "x"],
            [source + "/other", remote],
            [source, callback],
            ["https://127.0.0.1/doc", remote],
            ["https://internal.example.org:8888/doc", remote],
        ] as const)
            expect(
                await consent("test", nativeQuery(uri, client), "preview"),
            ).toBeNull();
        network.mockClear();
        dns.mockResolvedValue([
            { address: "1.1.1.1", family: 4, ttl: 60 },
            { address: "127.0.0.1", family: 4, ttl: 0 },
        ]);
        expect(
            await consent("test", nativeQuery(remote, source), "preview"),
        ).toBeNull();
        expect(network).not.toHaveBeenCalled();
    } finally {
        dns.mockRestore();
        network.mockRestore();
    }
    for (const ip of [
        "10.0.0.1",
        "127.0.0.1",
        "192.168.0.1",
        "100.64.0.2",
        "169.254.169.254",
        "::1",
        "fc00::1",
        "::ffff:127.0.0.1",
        "fe80::1",
    ])
        expect(publicAddress(ip)).toBeFalse();
    for (const uri of [
        "javascript:alert(1)",
        "https://*.example.org",
        "http://127.1/cb",
        "http://[::1]:0/cb",
        "http://localhost.evil.org:3000/cb",
        "https://user@a.example.org/",
        "https://a.example.org/#x",
    ])
        expect(validCallback(uri)).toBeFalse();
});
test.skipIf(!isolated)(
    "DCR binds hosted and local callbacks and enforces each registered client authentication method",
    async () => {
        const user = crypto.randomUUID(),
            clients: string[] = [];
        const hosted = "https://claude.ai/api/mcp/auth_callback";
        try {
            await db.execute(
                sql`INSERT INTO "user"(id,name,email,email_verified,created_at,updated_at) VALUES(${user},'Test',${user + "@example.test"},true,now(),now())`,
            );
            for (const method of [
                "none",
                "client_secret_basic",
                "client_secret_post",
            ]) {
                const entry = (await register({
                    client_name: "My app",
                    redirect_uris: [hosted, "http://[::1]/oauth"],
                    token_endpoint_auth_method: method,
                }))!;
                const id = entry.client_id;
                clients.push(id);
                expect(
                    await consent(user, nativeQuery(callback, id), "preview"),
                ).toBeNull();
                expect(
                    await consent(
                        user,
                        nativeQuery("http://[::1]:7777/oauth", id),
                        "preview",
                    ),
                ).toMatchObject({ client: "My app", local: true });
                const auth = await consent(
                    user,
                    nativeQuery(hosted, id),
                    "allow",
                );
                const code = new URL(auth!.redirect!).searchParams.get("code")!;
                const fields = {
                    grant_type: "authorization_code",
                    code,
                    redirect_uri: hosted,
                    code_verifier: verifier,
                    client_id: id,
                };
                expect(
                    (
                        await exchange(
                            form({ ...fields, client_secret: "wrong" }),
                        )
                    ).status,
                ).toBe(400);
                if (method !== "none")
                    expect((await exchange(form(fields))).status).toBe(400);
                const send = (params: Record<string, string>) => {
                    const req = form({ ...params, client_id: id });
                    if (method === "client_secret_basic")
                        req.headers.set(
                            "authorization",
                            "Basic " + btoa(id + ":" + entry.client_secret),
                        );
                    if (method === "client_secret_post")
                        return form({
                            ...params,
                            client_id: id,
                            client_secret: entry.client_secret!,
                        });
                    return req;
                };
                const response = await exchange(send(fields));
                expect(response.status).toBe(200);
                const credentials = (await response.json()) as Credentials;
                expect((await rpc(credentials.access_token)).status).toBe(200);
                expect(
                    (await revoke(send({ token: credentials.refresh_token })))
                        .status,
                ).toBe(200);
                expect((await rpc(credentials.access_token)).status).toBe(401);
            }
        } finally {
            await db.execute(sql`DELETE FROM "user" WHERE id=${user}`);
            for (const id of clients)
                await db.execute(sql`DELETE FROM import_client WHERE id=${id}`);
        }
    },
);

test.skipIf(!isolated)(
    "reconciliation is private to the grant, revisioned and cannot apply a draft",
    async () => {
        const { applyImport, preview } = await import("./store");
        const id = crypto.randomUUID(),
            other = crypto.randomUUID(),
            artist = "Duo " + id;
        const token = async () => {
            const reply = await consent(
                id,
                new URLSearchParams(request).toString(),
                "allow",
            );
            const code = new URL(reply!.redirect!).searchParams.get("code")!;
            const res = await exchange(
                form({
                    code,
                    code_verifier: verifier,
                    redirect_uri: callback,
                    grant_type: "authorization_code",
                }),
            );
            return ((await res.json()) as Credentials).access_token;
        };
        try {
            await db.execute(sql`INSERT INTO "user"(id,name,email,email_verified,created_at,updated_at)
            VALUES(${id},'Test',${id + "@example.test"},true,now(),now())`);
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${id},${artist})`,
            );
            await db.execute(sql`INSERT INTO release_group(id,artist_id,title,primary_artist_credit)
            VALUES (${id},${id},'Echo',${artist}),(${other},${id},'Echo',${artist})`);
            const first = await token(),
                second = await token();
            const call = async (
                access: string,
                name: string,
                args: Record<string, unknown>,
            ) => {
                const res = await rpc(access, { name, arguments: args });
                return (
                    (await res.json()) as {
                        result: {
                            isError?: boolean;
                            structuredContent?: {
                                id: string;
                                matched: number;
                                skipped: number;
                                needsReview: number;
                                revision: number;
                                rows: {
                                    reason: string;
                                    candidates: unknown[];
                                }[];
                            };
                        };
                    }
                ).result;
            };
            const prepared = await call(first, "prepare_album_import", {
                source: "QA",
                scale: 5,
                albums: [
                    { artist, title: "Echo", rating: 4 },
                    { artist, title: "Unknown" },
                ],
            });
            const data = prepared.structuredContent!;
            expect(data.needsReview).toBe(2);
            expect(data.rows.map((x) => x.reason)).toEqual([
                "ambiguous",
                "unmatched",
            ]);
            expect(data.rows[0]!.candidates.length).toBe(2);
            expect(JSON.stringify(prepared)).not.toContain("rating");
            const update = (fields: Record<string, unknown>, access = first) =>
                call(access, "reconcile_album_import", {
                    id: data.id,
                    ...fields,
                });
            expect((await update({}, second)).isError).toBeTrue();
            const match = { row: 1, albumId: id };
            expect(
                (
                    await update({
                        revision: 0,
                        changes: [
                            match,
                            { row: 2, albumId: crypto.randomUUID() },
                        ],
                    })
                ).isError,
            ).toBeTrue();
            expect(
                (
                    await update({
                        revision: 0,
                        changes: [match, { row: 2, albumId: id }],
                    })
                ).structuredContent!.rows[0]!.reason,
            ).toBe("duplicate");
            const fix = [{ row: 2, albumId: "skip" }];
            expect(
                (await update({ revision: 0, changes: fix })).isError,
            ).toBeTrue();
            expect(
                (await update({ revision: 1, changes: fix })).structuredContent,
            ).toMatchObject({
                matched: 1,
                skipped: 1,
                needsReview: 0,
                revision: 2,
            });
            const rows = await preview(id, data.id);
            expect(rows?.[0]?.match?.id).toBe(id);
            expect(rows?.[0]?.album.rating).toBe(80);
            expect(rows?.[1]?.choice).toBe("skipped");
            const picks = [{ index: 0, id, previous: null, replace: false }];
            expect(await applyImport(id, data.id, picks, 1)).toBeNull();
            expect(
                (
                    await db.execute(
                        sql`SELECT 1 FROM user_library_item WHERE user_id=${id}`,
                    )
                ).rows,
            ).toEqual([]);
            expect(await applyImport(id, data.id, picks, 2)).toEqual({
                imported: 1,
            });
            expect((await update({})).isError).toBeTrue();
        } finally {
            await db.execute(sql`DELETE FROM "user" WHERE id=${id}`);
            await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
        }
    },
);

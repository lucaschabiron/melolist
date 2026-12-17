import { test, expect } from "bun:test";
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
import { handleMcp } from "./mcp";
import { randomBytes } from "node:crypto";

const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const client = register({
    redirect_uris: [callback],
    token_endpoint_auth_method: "none",
})!.client_id;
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
const rpc = (access: string) =>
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
                method: "tools/list",
                params: {},
            }),
        }),
    );
test("only exact ChatGPT callbacks, PKCE S256 and the import resource can reach consent", async () => {
    for (const url of [
        "https://example.test/",
        "https://chatgpt.com/connector/oauth/../home",
        callback + "?next=test",
        callback + "#x",
    ]) {
        expect(register({ redirect_uris: [url] })).toBeNull();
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

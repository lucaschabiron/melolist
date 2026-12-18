import { test, expect } from "bun:test";
import { previewOrigin } from "../../../../packages/db/src/preview";
import { auth } from "./auth";
const env = {
    RAILWAY_PROJECT_ID: "77b67134-ccb4-4f9b-8604-056a3bda132f",
    RAILWAY_ENVIRONMENT_ID: "6af7b3c5-5afb-455b-b09f-cd38f41142c6",
    RAILWAY_ENVIRONMENT_NAME: "melolist-pr-6",
    RAILWAY_SERVICE_WEB_URL: "web-melolist-pr-6.up.railway.app",
    DATABASE_URL: "postgres://postgres.railway.internal/postgres",
    REDIS_URL: "redis://redis.railway.internal",
};
test("preview requires matching Railway project, environment, service domain and private databases", () => {
    expect(previewOrigin({})).toBeNull();
    expect(
        previewOrigin({ ...env, RAILWAY_ENVIRONMENT_NAME: "production" }),
    ).toBeNull();
    expect(
        previewOrigin({ ...env, RAILWAY_ENVIRONMENT_NAME: "staging" }),
    ).toBeNull();
    expect(previewOrigin(env)).toBe("https://" + env.RAILWAY_SERVICE_WEB_URL);
    for (const change of [
        { RAILWAY_PROJECT_ID: "other" },
        { RAILWAY_ENVIRONMENT_ID: "17ad991a-3a30-4a3e-8dd8-da3dff302d14" },
        { RAILWAY_SERVICE_WEB_URL: "melolist.com" },
        { DATABASE_URL: "postgres://external.example.com/db" },
        { REDIS_URL: "redis://external.example.com" },
    ]) {
        expect(() => previewOrigin({ ...env, ...change })).toThrow();
    }
});
test("outside a PR a request cannot enable the demo route", async () => {
    const origin = "https://" + env.RAILWAY_SERVICE_WEB_URL;
    const response = await auth.handler(
        new Request(origin + "/api/auth/demo", {
            method: "POST",
            headers: { origin, "Content-Type": "application/json" },
            body: "{}",
        }),
    );
    expect(response.status).toBe(404);
    expect(response.headers.has("set-cookie")).toBeFalse();
});

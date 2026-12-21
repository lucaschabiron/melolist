import { defineConfig } from "@playwright/test";

const url = new URL(process.env.MELOLIST_UI_URL ?? "http://127.0.0.1:3001");
if (
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.protocol !== "http:"
) {
    throw new Error("Run browser tests against a local MeloList instance.");
}

export default defineConfig({
    testDir: "./tests/browser",
    testMatch: "**/*.pw.ts",
    workers: 1,
    timeout: 60_000,
    expect: { timeout: 10_000 },
    use: {
        baseURL: url.origin,
        channel: process.env.MELOLIST_UI_BROWSER ?? "chrome",
        locale: "fr-FR",
        reducedMotion: "reduce",
    },
});

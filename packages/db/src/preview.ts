// Railway generates these names and domains for this project's ephemeral PRs.
// Neither an incoming Host header nor a client-supplied flag can enable a demo.
export function previewOrigin(env: Record<string, string | undefined>) {
    const name = env.RAILWAY_ENVIRONMENT_NAME;
    if (!name || !/^melolist-pr-[1-9]\d*$/.test(name)) return null;
    const host = "web-" + name + ".up.railway.app";
    if (
        env.RAILWAY_PROJECT_ID !== "77b67134-ccb4-4f9b-8604-056a3bda132f" ||
        !env.RAILWAY_ENVIRONMENT_ID ||
        env.RAILWAY_ENVIRONMENT_ID === "17ad991a-3a30-4a3e-8dd8-da3dff302d14" ||
        env.RAILWAY_SERVICE_WEB_URL !== host ||
        !env.DATABASE_URL ||
        new URL(env.DATABASE_URL).hostname !== "postgres.railway.internal" ||
        !env.REDIS_URL ||
        new URL(env.REDIS_URL).hostname !== "redis.railway.internal"
    ) {
        throw new Error(
            "PR requires its own Railway web, Postgres and Redis services",
        );
    }
    return "https://" + host;
}
export const preview = previewOrigin(process.env);

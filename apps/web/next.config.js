import process from "node:process";

// Build browser calls against the PR itself, even when Railway copies
// NEXT_PUBLIC_API_URL from production. SSR uses the private API service.
const pr = process.env.RAILWAY_ENVIRONMENT_NAME?.match(
    /^melolist-pr-([1-9]\d*)$/,
)?.[1];
if (pr) {
    process.env.NEXT_PUBLIC_API_URL =
        "https://web-melolist-pr-" + pr + ".up.railway.app";
    if (
        !process.env.INTERNAL_API_URL ||
        new URL(process.env.INTERNAL_API_URL).hostname !==
            "api.railway.internal"
    )
        throw new Error("Preview requires Railway's private API");
}

/** @type {import('next').NextConfig} */
const nextConfig = {
    env: { NEXT_PUBLIC_PREVIEW_PR: pr ?? "" },
    async redirects() {
        return [
            {
                source: "/tracks",
                destination: "/discover/tracks",
                permanent: false,
            },
            {
                source: "/release-groups/:id",
                destination: "/albums/:id",
                permanent: true,
            },
        ];
    },
    async headers() {
        return [
            ...(pr
                ? [
                      {
                          source: "/:path*",
                          headers: [
                              {
                                  key: "X-Robots-Tag",
                                  value: "noindex, nofollow",
                              },
                          ],
                      },
                  ]
                : []),
            {
                source: "/admin/:path*",
                headers: [
                    {
                        key: "Content-Security-Policy",
                        value: "frame-ancestors 'none'; form-action 'self'; base-uri 'self'",
                    },
                    { key: "X-Robots-Tag", value: "noindex, nofollow" },
                    { key: "Referrer-Policy", value: "no-referrer" },
                    { key: "X-Frame-Options", value: "DENY" },
                    { key: "Cache-Control", value: "private, no-store" },
                ],
            },
            {
                source: "/connect/:path*",
                headers: [
                    {
                        key: "Content-Security-Policy",
                        value: "frame-ancestors 'none'",
                    },
                    { key: "X-Frame-Options", value: "DENY" },
                    { key: "Referrer-Policy", value: "no-referrer" },
                ],
            },
        ];
    },
    async rewrites() {
        const internal = process.env.INTERNAL_API_URL;
        if (!internal) return [];
        const origin = new URL(internal).origin;
        return [
            "/api/auth",
            "/catalog",
            "/users",
            "/avatars",
            "/health",
            "/mcp",
            "/oauth",
            "/.well-known/oauth-authorization-server",
            "/.well-known/oauth-protected-resource",
        ].map((prefix) => ({
            source: prefix + "/:path*",
            destination: origin + prefix + "/:path*",
        }));
    },
};

export default nextConfig;

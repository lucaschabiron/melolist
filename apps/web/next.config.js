import process from "node:process";

/** @type {import('next').NextConfig} */
const nextConfig = {
    async redirects() {
        return [
            {
                source: "/release-groups/:id",
                destination: "/albums/:id",
                permanent: true,
            },
        ];
    },
    async headers() {
        return [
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

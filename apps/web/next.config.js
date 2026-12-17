import process from "node:process";

/** @type {import('next').NextConfig} */
const nextConfig = {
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
        ].map((prefix) => ({
            source: prefix + "/:path*",
            destination: origin + prefix + "/:path*",
        }));
    },
};

export default nextConfig;

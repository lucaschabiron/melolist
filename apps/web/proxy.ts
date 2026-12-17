export { proxy } from "./lib/auth-proxy";

export const config = {
    matcher: [
        "/profile/:handle",
        "/((?!login|signup|forgot-password|reset-password|auth-unavailable|api|catalog/|users/|avatars/|mcp|health|_next|.*\\..*).*)",
    ],
};

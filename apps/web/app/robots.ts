import type { MetadataRoute } from "next";
import { origin } from "../lib/public-music";
export default function robots(): MetadataRoute.Robots {
    return {
        rules: {
            userAgent: "*",
            allow: "/",
            disallow: [
                "/api/",
                "/catalog/",
                "/users/",
                "/oauth/",
                "/connect/",
                "/mcp",
                "/settings",
                "/library",
            ],
        },
        sitemap: origin + "/sitemap.xml",
    };
}

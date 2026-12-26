import { pageGroup } from "./vitals";
import type { Measurement } from "./analytics";

export function collector(base?: string, website?: string) {
    if (
        !base ||
        !website ||
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(website)
    )
        return;
    try {
        const url = new URL(base);
        if (
            url.protocol !== "https:" ||
            url.username ||
            url.password ||
            url.search ||
            url.hash
        )
            return;
        return {
            endpoint: url.href.replace(/\/+$/, "") + "/api/send",
            website,
        };
    } catch {
        return;
    }
}

const config = collector(
    process.env.NEXT_PUBLIC_UMAMI_URL?.trim(),
    process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID?.trim(),
);

// Keep titles, identifiers and searches out of both URLs and referrers.
export function analyticsPath(pathname: string) {
    const path = pathname.split(/[?#]/, 1)[0]!;
    const group = pageGroup(path);
    if (!group) return;
    if (group === "home") return "/";
    if (/^\/discover\/(artists|albums|tracks)(?:\/[1-9]\d{0,4})?$/.test(path))
        return path;
    return "/" + group;
}

export function sourceDomain(referrer: string, hostname: string) {
    try {
        const url = new URL(referrer);
        if (
            ["https:", "http:"].includes(url.protocol) &&
            url.hostname !== hostname
        )
            return url.origin;
    } catch {
        // Empty or malformed referrer.
    }
}

export function send({ type, ...fields }: Measurement) {
    if (
        !config ||
        process.env.NEXT_PUBLIC_PREVIEW_PR ||
        typeof window === "undefined" ||
        navigator.doNotTrack === "1" ||
        (navigator as Navigator & { globalPrivacyControl?: boolean })
            .globalPrivacyControl
    )
        return;

    const payload = {
        website: config.website,
        hostname: location.hostname,
        language: navigator.language,
        screen: screen.width + "x" + screen.height,
        ...fields,
    };
    void fetch(config.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        keepalive: true,
        body: JSON.stringify({ type, payload }),
    }).catch(() => {});
}

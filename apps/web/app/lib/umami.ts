import { pageGroup } from "./vitals";
import type { Measurement } from "./analytics";
import { createJourney } from "./audience";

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

const nextStep = createJourney();

export function send(message: Measurement, pathname?: string) {
    if (
        !config ||
        process.env.NEXT_PUBLIC_PREVIEW_PR ||
        typeof window === "undefined" ||
        location.pathname === "/admin" ||
        navigator.doNotTrack === "1" ||
        (navigator as Navigator & { globalPrivacyControl?: boolean })
            .globalPrivacyControl
    )
        return;

    const { type, ...fields } = message;
    const payload = {
        website: config.website,
        hostname: location.hostname,
        language: navigator.language,
        screen: screen.width + "x" + screen.height,
        ...fields,
    };
    const options: RequestInit = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        keepalive: true,
    };
    void fetch(config.endpoint, {
        ...options,
        body: JSON.stringify({ type, payload }),
    }).catch(() => {});
    // Keep catalog IDs and the short-lived journey key out of Umami.
    if (
        process.env.NEXT_PUBLIC_CATALOG_ANALYTICS === "true" &&
        process.env.NEXT_PUBLIC_API_URL &&
        window.isSecureContext
    ) {
        const step = nextStep(message, pathname);
        if (step)
            void fetch(
                new URL("/catalog/audience", process.env.NEXT_PUBLIC_API_URL),
                {
                    ...options,
                    body: JSON.stringify(step),
                },
            ).catch(() => {});
    }
}

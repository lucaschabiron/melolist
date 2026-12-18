import { pageGroup } from "./vitals";

// Events use fixed labels and locations, even when triggered from a private page.
const actions = {
    "signup-requested": "/signup",
    "library-added": "/library",
    "album-rated": "/library",
    "listen-started": "/library",
    "listen-saved": "/library",
    "track-rated": "/library",
    "review-created": "/reviews",
    "duel-voted": "/rankings",
    "import-applied": "/imports",
};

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

// Only public catalogue links can include a detail segment. Never include a
// listener handle, list name, review, search term, query string or fragment.
export function analyticsPath(pathname: string) {
    const path = pathname.split(/[?#]/, 1)[0]!;
    const group = pageGroup(path);
    if (!group) return;
    if (group === "home") return "/";
    if (/^\/discover\/(artists|albums|tracks)(?:\/[1-9]\d{0,4})?$/.test(path))
        return path;
    if (group === "artist" || group === "album" || group === "track") {
        const detail = path.split("/")[2];
        if (
            detail &&
            /^(?:[a-z0-9-]{1,83}~)?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(
                detail,
            )
        )
            return "/" + group + "/" + detail;
    }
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

function sendVisit(
    url: string,
    referrer?: string,
    name?: keyof typeof actions,
) {
    if (
        !config ||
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
        url,
        referrer,
        name,
    };
    void fetch(config.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        keepalive: true,
        body: JSON.stringify({ type: "event", payload }),
    }).catch(() => {});
}

export function trackAction(name: keyof typeof actions) {
    sendVisit(actions[name], undefined, name);
}

export function trackPage(pathname: string, previous: string | null) {
    if (!config) return;
    const url = analyticsPath(pathname);
    if (!url) return;
    sendVisit(
        url,
        previous === null
            ? sourceDomain(document.referrer, location.hostname)
            : analyticsPath(previous),
    );
}

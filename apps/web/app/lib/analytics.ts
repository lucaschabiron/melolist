import type { Kind, Provider } from "../streaming/links";
import { analyticsPath, send, sourceDomain } from "./umami";

// Each event has a closed vocabulary. Never forward a form, a URL or an
// arbitrary properties object from a component.
const memberActions = {
    "login-succeeded": "/login",
    "favorite-added": "/library",
    "queue-added": "/library",
    "rating-started": "/library",
    "library-added": "/library",
    "album-rated": "/library",
    "listen-started": "/library",
    "listen-saved": "/library",
    "track-rated": "/library",
    "review-created": "/reviews",
    "duel-voted": "/rankings",
    "import-applied": "/imports",
};

const accountActions = {
    "signup-clicked": "/signup",
    "signup-started": "/signup",
    "signup-requested": "/signup",
    "login-clicked": "/login",
};

type SearchSource = "quick" | "discover";
type Target = Kind | "profile";
type Action =
    | [keyof typeof memberActions | keyof typeof accountActions]
    | ["streaming-opened", { kind: Kind }]
    | ["streaming-clicked", { kind: Kind; provider: Provider }]
    | ["search-submitted" | "search-empty", { source: SearchSource }]
    | ["search-selected", { source: SearchSource; target: Target }]
    | ["catalog-clicked", { target: Kind }]
    | ["review-clicked"];

type Segment = "engaged" | "highIntent" | "explorer" | "member";
type Properties = Partial<Record<Segment, "yes">>;
type Traffic = "standard" | "automated" | "rapid";
export type Measurement =
    | {
          type: "event";
          url: string;
          tag: Traffic;
          referrer?: string;
          name?: Action[0];
          data?: Record<string, string>;
      }
    | { type: "identify"; data: Properties };

export function createAnalytics(
    emit: (message: Measurement, pathname?: string) => void,
    automated: boolean,
    clock = () => performance.now(),
) {
    // Anonymous session properties only move forward. A new tab must never
    // clear a previous action. Suppress duplicate writes within this document.
    const seen = new Set<Segment>();
    const recent: number[] = [];
    let rapidUntil = 0;
    function traffic(now = clock()): Traffic {
        if (automated) return "automated";
        return now < rapidUntil ? "rapid" : "standard";
    }

    function mark(...segments: Segment[]) {
        if (traffic() !== "standard") return;
        const data: Properties = {};
        for (const segment of segments) {
            if (seen.has(segment)) continue;
            seen.add(segment);
            data[segment] = "yes";
        }
        if (Object.keys(data).length) emit({ type: "identify", data });
    }

    function page(pathname: string, previous: string | null) {
        const now = clock();
        const url = analyticsPath(pathname);
        if (!url) return;
        recent.push(now);
        if (recent.length > 6) recent.shift();
        if (recent.length === 6 && now - recent[0]! <= 2000)
            rapidUntil = now + 30000;
        const referrer =
            previous === null
                ? typeof document === "undefined"
                    ? undefined
                    : sourceDomain(document.referrer, location.hostname)
                : analyticsPath(previous);
        emit({ type: "event", url, tag: traffic(now), referrer }, pathname);
    }

    function action(...[name, details]: Action) {
        const tag = traffic();
        function event(url: string, data?: Record<string, string>) {
            emit({ type: "event", name, url, tag, data });
        }
        switch (name) {
            case "streaming-opened":
                event("/" + details.kind, { kind: details.kind });
                mark("engaged");
                break;
            case "streaming-clicked":
                event("/" + details.kind, {
                    kind: details.kind,
                    provider: details.provider,
                });
                mark("engaged", "highIntent");
                break;
            case "search-empty":
                event("/discover", { source: details.source });
                break;
            case "search-submitted":
                event("/discover", { source: details.source });
                mark("engaged", "explorer");
                break;
            case "search-selected":
                event("/discover", {
                    source: details.source,
                    target: details.target,
                });
                mark("engaged", "explorer");
                break;
            case "catalog-clicked":
                event("/" + details.target, { target: details.target });
                mark("engaged", "explorer");
                break;
            case "review-clicked":
                event("/community");
                mark("engaged");
                break;
            case "rating-started":
                event(memberActions[name]);
                mark("engaged", "member", "highIntent");
                break;
            case "signup-clicked":
            case "signup-started":
            case "signup-requested":
            case "login-clicked":
                event(accountActions[name]);
                mark("engaged", "highIntent");
                break;
            default:
                event(memberActions[name]);
                mark("engaged", "member");
        }
    }

    return { action, page, member: () => mark("member") };
}

export const {
    action: trackAction,
    page: trackPage,
    member: trackMember,
} = createAnalytics(
    send,
    typeof navigator !== "undefined" &&
        (navigator.webdriver || /HeadlessChrome/i.test(navigator.userAgent)),
);

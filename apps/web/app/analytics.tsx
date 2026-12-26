"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { pageGroup } from "./lib/vitals";
import { trackAction, trackPage } from "./lib/analytics";

// Capture the intent before Next changes the URL. Only allowlisted route
// families leave this handler, never the clicked text or the destination.
function clicked(event: MouseEvent) {
    if (!event.isTrusted || !(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>("a[href]");
    if (
        !link ||
        link.origin !== location.origin ||
        link.closest("[data-search]")
    )
        return;
    const path = location.pathname;
    if (!pageGroup(path) && path !== "/login" && path !== "/signup") return;
    const entry = link.dataset.entry;
    if (entry === "signup" || link.pathname === "/signup")
        return trackAction("signup-clicked");
    if (entry === "login" || link.pathname === "/login")
        return trackAction("login-clicked");
    if (link.pathname.startsWith("/review/"))
        return trackAction("review-clicked");
    const target = pageGroup(link.pathname);
    if (
        target !== "track" &&
        target !== "album" &&
        target !== "artist" &&
        target !== "profile"
    )
        return;
    if (path === "/discover" && new URLSearchParams(location.search).has("q")) {
        trackAction("search-selected", { source: "discover", target });
    } else if (target !== "profile") trackAction("catalog-clicked", { target });
}

function searched(event: SubmitEvent) {
    if (
        event.target instanceof HTMLFormElement &&
        event.target.hasAttribute("data-music-search")
    )
        trackAction("search-submitted", { source: "discover" });
}

export function EmptySearch() {
    const sent = useRef(false);
    useEffect(() => {
        if (!sent.current) trackAction("search-empty", { source: "discover" });
        sent.current = true;
    }, []);
    return null;
}

export function Analytics() {
    useEffect(() => {
        document.addEventListener("click", clicked, true);
        document.addEventListener("submit", searched, true);
        return () => {
            document.removeEventListener("click", clicked, true);
            document.removeEventListener("submit", searched, true);
        };
    }, []);
    const pathname = usePathname();
    const previous = useRef<string | null>(null);
    useEffect(() => {
        if (previous.current === pathname) return;
        const from = previous.current;
        previous.current = pathname;
        trackPage(pathname, from);
    }, [pathname]);
    return null;
}

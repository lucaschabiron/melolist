export function rankingKind(tab: unknown, kind: unknown) {
    return tab === "rankings" && (kind === "albums" || kind === "tracks")
        ? kind
        : undefined;
}

export function albumIntent(value: unknown) {
    return value === "listen" || value === "review" || value === "rate"
        ? value
        : undefined;
}
export type AlbumIntent = NonNullable<ReturnType<typeof albumIntent>>;

// Keep only destinations supported by the login flow across account creation.
export function authReturn(params: Pick<URLSearchParams, "get">) {
    const next = params.get("next");
    const profile = params.get("profile");
    const consent = params.get("connect");
    const query = new URLSearchParams();
    let destination = "/";
    if (consent && consent.length <= 8192) {
        const resume = new URLSearchParams(consent).toString();
        destination = "/connect/mcp?" + resume;
        query.set("connect", resume);
    } else if (
        next &&
        /^\/(?:artists|tracks|albums|release-groups)\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(
            next,
        )
    ) {
        destination = next;
        query.set("next", next);
        const action = albumIntent(params.get("action"));
        if (next.startsWith("/albums/") && action) {
            destination += "?action=" + action;
            query.set("action", action);
        }
    } else if (
        profile &&
        /^[a-z0-9_.]{2,30}$/i.test(profile) &&
        profile !== ".."
    ) {
        destination = "/profile/" + profile.toLowerCase();
        query.set("profile", profile);
        const kind = rankingKind(params.get("tab"), params.get("kind"));
        if (kind) {
            destination += "?tab=rankings&kind=" + kind;
            query.set("tab", "rankings");
            query.set("kind", kind);
        }
    }
    const suffix = query.size ? "?" + query.toString() : "";
    return {
        destination,
        login: "/login" + suffix,
        signup: "/signup" + suffix,
    };
}

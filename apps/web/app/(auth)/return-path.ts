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
    } else if (
        profile &&
        /^[a-z0-9_.]{2,30}$/i.test(profile) &&
        profile !== ".."
    ) {
        destination = "/profile/" + profile;
        query.set("profile", profile);
    }
    const suffix = query.size ? "?" + query.toString() : "";
    return {
        destination,
        login: "/login" + suffix,
        signup: "/signup" + suffix,
    };
}

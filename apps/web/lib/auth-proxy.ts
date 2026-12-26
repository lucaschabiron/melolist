import { rankingKind } from "../app/(auth)/return-path";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiBaseUrl } from "./config";

const sessionEndpoint = new URL("/api/auth/get-session", apiBaseUrl);

type SessionResponse = {
    session: Record<string, unknown>;
    user: Record<string, unknown>;
} | null;

const appendSetCookieHeaders = (source: Headers, target: Headers) => {
    const headersWithGetSetCookie = source as Headers & {
        getSetCookie?: () => string[];
    };

    if (typeof headersWithGetSetCookie.getSetCookie === "function") {
        for (const cookie of headersWithGetSetCookie.getSetCookie()) {
            target.append("set-cookie", cookie);
        }
        return;
    }

    const setCookie = source.get("set-cookie");
    if (setCookie) target.append("set-cookie", setCookie);
};

const getSession = async (request: NextRequest) => {
    const headers = new Headers();
    const cookie = request.headers.get("cookie");

    if (cookie) headers.set("cookie", cookie);
    headers.set("accept", "application/json");

    return fetch(sessionEndpoint, {
        method: "GET",
        headers,
        cache: "no-store",
    });
};

const redirectToAuthUnavailable = (request: NextRequest) => {
    const url = new URL("/auth-unavailable", request.url);
    url.searchParams.set("from", request.nextUrl.pathname);
    return NextResponse.redirect(url);
};

function welcome(request: NextRequest) {
    const url = request.nextUrl.clone();
    url.pathname = "/welcome";
    const response = NextResponse.rewrite(url);
    // The same public URL serves a personal feed when a session is present.
    response.headers.set("Cache-Control", "private, no-store");
    return response;
}

export async function proxy(request: NextRequest) {
    const { pathname } = request.nextUrl;
    if (pathname === "/design-system" && process.env.NODE_ENV === "development")
        return NextResponse.next();
    if (
        /^\/(?:welcome|discover|charts|community|new-releases|guides|artist|album|track|listener|list|review|sitemaps)(?:\/|$)/.test(
            pathname,
        )
    )
        return NextResponse.next();
    if (["/legal", "/privacy", "/terms"].includes(pathname))
        return NextResponse.next();
    const publicAlias = pathname.match(
        /^\/(artists|albums|tracks|profile)\/([^/]+)$/,
    );
    const hub =
        pathname === "/rankings"
            ? "/charts"
            : pathname === "/reviews"
              ? "/community"
              : null;
    const login = new URL("/login", request.url);
    const handle = pathname.match(/^\/profile\/([a-z0-9_.]{2,30})$/i)?.[1];
    const query = request.nextUrl.searchParams;
    const kind = rankingKind(query.get("tab"), query.get("kind"));
    function guest() {
        const error = query.get("error");
        if (error === "TOKEN_EXPIRED" || error === "INVALID_TOKEN") {
            login.searchParams.set("verification", "expired");
            if (publicAlias && !handle)
                login.searchParams.set("next", pathname);
            if (!handle || !kind) return NextResponse.redirect(login);
        }
        if (pathname === "/") return welcome(request);
        // Never send a member board to the public listener page. Visibility
        // and publication are checked for the viewer after authentication.
        if (handle && kind) {
            login.searchParams.set("profile", handle);
            login.searchParams.set("tab", "rankings");
            login.searchParams.set("kind", kind);
            return NextResponse.redirect(login);
        }
        if (publicAlias || hub) {
            const destination = request.nextUrl.clone();
            const routes: Record<string, string> = {
                artists: "artist",
                albums: "album",
                tracks: "track",
                profile: "listener",
            };
            destination.pathname = publicAlias
                ? "/" + routes[publicAlias[1]!] + "/" + publicAlias[2]
                : hub!;
            const response = NextResponse.rewrite(destination);
            response.headers.set("Cache-Control", "private, no-store");
            return response;
        }
        return NextResponse.redirect(login);
    }
    if (
        (pathname === "/" || publicAlias || hub) &&
        !request.headers.get("cookie")
    )
        return guest();

    let sessionResponse: Response;

    try {
        sessionResponse = await getSession(request);
    } catch {
        return redirectToAuthUnavailable(request);
    }

    let session: SessionResponse = null;

    if (sessionResponse.status >= 500) {
        return redirectToAuthUnavailable(request);
    }

    if (sessionResponse.ok) {
        try {
            session = (await sessionResponse.json()) as SessionResponse;
        } catch {
            return redirectToAuthUnavailable(request);
        }
    }

    if (
        (pathname === "/connect/chatgpt" || pathname === "/connect/mcp") &&
        request.nextUrl.search.length <= 8192
    ) {
        login.searchParams.set("connect", request.nextUrl.search.slice(1));
    }
    const response = session ? NextResponse.next() : guest();

    appendSetCookieHeaders(sessionResponse.headers, response.headers);

    return response;
}

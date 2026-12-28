import { apiBaseUrl } from "../../../../lib/config";

// Keep the HttpOnly grant on the web host, even with a separate API origin.
// The API verifies the original browser origin against its configured APP_URL.
export async function POST(request: Request) {
    const headers = new Headers({ "Cache-Control": "private, no-store" });
    const origin = request.headers.get("origin");
    if (!origin || request.headers.get("sec-fetch-site") !== "same-origin")
        return new Response(null, { status: 403, headers });
    if (
        request.headers.get("content-type") !== "application/json" ||
        Number(request.headers.get("content-length") ?? Infinity) > 128
    )
        return new Response(null, { status: 400, headers });
    const response = await fetch(
        new URL("users/me/analytics/access", apiBaseUrl),
        {
            method: "POST",
            headers: {
                cookie: request.headers.get("cookie") ?? "",
                origin,
                "content-type": "application/json",
            },
            body: await request.text(),
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
            redirect: "error",
        },
    ).catch(() => null);
    const cookie = response?.headers.get("set-cookie");
    if (response?.status === 204 && cookie) headers.set("set-cookie", cookie);
    return new Response(null, { status: response?.status ?? 503, headers });
}

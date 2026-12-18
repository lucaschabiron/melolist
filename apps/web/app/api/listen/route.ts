import { apiBaseUrl } from "../../../lib/config";
import { destination, isProvider, type Matches } from "../../streaming/links";

export async function GET(request: Request) {
    const params = new URL(request.url).searchParams;
    const provider = params.get("provider");
    const kind = params.get("kind");
    const id = params.get("id");
    const query = params.get("q");
    if (
        !isProvider(provider) ||
        (kind !== "artist" && kind !== "album" && kind !== "track") ||
        !id ||
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) ||
        !query ||
        query.length > 512
    )
        return new Response(null, { status: 400 });

    let match: string | undefined;
    try {
        const response = await fetch(
            new URL("catalog/public/listen/" + kind + "/" + id, apiBaseUrl),
            {
                cache: "no-store",
                signal: AbortSignal.timeout(5500),
            },
        );
        if (response.ok) match = ((await response.json()) as Matches)[provider];
    } catch {
        // The provider search still works if lookup is unavailable.
    }
    const { href } = destination(provider, kind, query, match);
    return new Response(null, {
        status: 302,
        headers: {
            Location: href,
            "Cache-Control": "private, no-store",
            "Referrer-Policy": "no-referrer",
            "X-Robots-Tag": "noindex",
        },
    });
}

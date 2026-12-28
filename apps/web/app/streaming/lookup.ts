import { apiBaseUrl } from "../../lib/config";
import type { Kind, Matches } from "./links";

export async function lookupLinks(
    kind: Kind,
    id: string,
    signal?: AbortSignal,
    trackId?: string,
): Promise<Matches> {
    const url = new URL(
        "catalog/public/listen/" + kind + "/" + encodeURIComponent(id),
        apiBaseUrl,
    );
    // A cold track preview may need the album, its songs and the recording
    // fallback. Switching tracks still cancels the entire request immediately.
    const contextual = kind === "track" && trackId;
    if (contextual) url.searchParams.set("trackId", contextual);
    const timeout = AbortSignal.timeout(contextual ? 12000 : 5500);
    const response = await fetch(url, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) throw Error("Streaming links unavailable");
    return response.json();
}

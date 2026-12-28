import { apiBaseUrl } from "../../lib/config";
import type { Kind, Matches } from "./links";

export async function lookupLinks(
    kind: Kind,
    id: string,
    signal?: AbortSignal,
): Promise<Matches> {
    const timeout = AbortSignal.timeout(5500);
    const response = await fetch(
        new URL(
            "catalog/public/listen/" + kind + "/" + encodeURIComponent(id),
            apiBaseUrl,
        ),
        {
            credentials: "omit",
            referrerPolicy: "no-referrer",
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        },
    );
    if (!response.ok) throw Error("Streaming links unavailable");
    return response.json();
}

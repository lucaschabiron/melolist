import { mock } from "bun:test";
import { listenPath } from "../app/streaming/links";

mock.module("./config", () => ({ apiBaseUrl: "https://catalog.invalid/" }));
const { GET } = await import("../app/api/listen/route");
const originalFetch = globalThis.fetch;

export function resetFetch() {
    globalThis.fetch = originalFetch;
}

// The preferred service opens a redirect in a separate tab for each pick.
export function preferredService() {
    const pending = new Map<string, (response: Response) => void>();
    Object.assign(globalThis, {
        fetch: (url: URL) =>
            new Promise<Response>((resolve) => {
                pending.set(url.pathname, resolve);
            }),
    });
    return (id: string, title: string) => {
        const path = listenPath("apple", "album", id, title);
        const redirect = GET(new Request(new URL(path, "https://app.invalid")));
        return async (response: Response) => {
            const finish = pending.get("/catalog/public/listen/album/" + id);
            if (!finish) throw Error("Missing lookup for album " + id);
            finish(response);
            return (await redirect).headers.get("Location");
        };
    };
}

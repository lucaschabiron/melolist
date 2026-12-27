import type { Measurement } from "./analytics";

const music =
    /^\/(album|track|artist)s?\/(?:[^/?#]*~)?([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;

// A document-local journey, with no persistent cookie, account or browser ID.
// Number before sending so concurrent requests can arrive in either order.
export function createJourney(clock = Date.now) {
    let visit: string | undefined;
    let position = 0;
    let last = 0;
    return (event: Measurement, pathname?: string) => {
        if (event.type !== "event") return;
        const step =
            event.name ??
            (event.url.startsWith("/discover/") ? "/discover" : event.url);
        let item: string | undefined;
        if (step === "/album" || step === "/track" || step === "/artist") {
            const match = music.exec(pathname?.split(/[?#]/, 1)[0] ?? "");
            if (!match || "/" + match[1] !== step) return;
            item = match[2];
        }
        const now = clock();
        if (!visit || now - last >= 30 * 60 * 1000 || position >= 200) {
            visit = crypto.randomUUID();
            position = 0;
        }
        last = now;
        return {
            visit,
            position: ++position,
            step,
            ...(item ? { item } : {}),
            tag: event.tag,
        };
    };
}

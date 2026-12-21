type ProfileTrackItem = {
    id: string;
    recordingId: string;
    title: string;
    lengthMs: number | null;
    rating: number;
    releaseGroup: {
        title: string;
        primaryArtistCredit: string;
        year: number | null;
    };
};

export type TrackPage = {
    items: ProfileTrackItem[];
    total: number;
    revision: string;
};
export type TrackRead = TrackPage | "denied" | "error";
type Limit = 100 | 500;
type State = {
    page: TrackPage | null;
    limit: Limit;
    status: "ready" | "checking" | "loading" | "error" | "denied";
};

export async function readTracks(
    baseUrl: string,
    handle: string,
    offset: number,
    { signal, cookie }: { signal?: AbortSignal; cookie?: string } = {},
): Promise<TrackRead> {
    const url = new URL(
        `users/${encodeURIComponent(handle)}/tracks?limit=100&offset=${offset}`,
        baseUrl,
    );
    const timeout = AbortSignal.timeout(15000);
    try {
        const res = await fetch(url, {
            credentials: "include",
            cache: "no-store",
            headers: cookie ? { cookie } : undefined,
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        if ([401, 403, 404].includes(res.status)) return "denied";
        if (!res.ok) return "error";
        const data = (await res.json()) as
            | { privateProfile: true }
            | (TrackPage & { privateProfile: false });
        if (data.privateProfile) return "denied";
        if (
            data.privateProfile !== false ||
            !Array.isArray(data.items) ||
            !data.items.every(
                (track) =>
                    typeof track?.recordingId === "string" &&
                    typeof track.title === "string" &&
                    Number.isFinite(track.rating) &&
                    track.releaseGroup,
            ) ||
            !Number.isSafeInteger(data.total) ||
            data.total < 0 ||
            typeof data.revision !== "string" ||
            data.items.length !==
                Math.min(100, Math.max(0, data.total - offset))
        )
            return "error";
        return {
            items: data.items,
            total: data.total,
            revision: data.revision,
        };
    } catch {
        return "error";
    }
}

// One instance per profile visit. Leaving the Tracks tab keeps its pages.
export class ProfileTracks {
    private state: State;
    private controller?: AbortController;
    private listeners = new Set<() => void>();

    constructor(
        initial: TrackRead,
        private read: (
            offset: number,
            signal: AbortSignal,
        ) => Promise<TrackRead>,
    ) {
        this.state =
            typeof initial === "string"
                ? { limit: 100, page: null, status: initial }
                : { limit: 100, page: initial, status: "ready" };
    }

    snapshot = () => this.state;
    subscribe = (notify: () => void) => {
        this.listeners.add(notify);
        return () => {
            this.listeners.delete(notify);
        };
    };

    private update(next: State) {
        this.state = next;
        this.listeners.forEach((notify) => notify());
    }

    cancel = () => this.controller?.abort();

    refresh = () => this.restore(this.state.limit);
    restore = (limit: Limit) => this.load(limit, true);
    show = (limit: Limit) => this.load(limit, this.state.status === "checking");

    private async load(limit: Limit, recheck: boolean) {
        this.cancel();
        this.controller = new AbortController();
        const { signal } = this.controller;
        let { page } = this.state;
        let restarted = false;
        while (
            recheck ||
            !page ||
            page.items.length < Math.min(limit, page.total)
        ) {
            this.update({
                page,
                limit,
                status: recheck ? "checking" : "loading",
            });
            const next = await this.read(
                recheck ? 0 : (page?.items.length ?? 0),
                signal,
            );
            if (signal.aborted) return;
            if (typeof next === "string") {
                this.update({
                    page: next === "denied" || recheck ? null : page,
                    limit,
                    status: next,
                });
                return;
            }
            const changed =
                page?.revision !== next.revision || page.total !== next.total;
            if (recheck) {
                if (changed) page = next;
                recheck = false;
                continue;
            }
            if (page && changed) {
                // Restart once. Continual edits should not keep the browser fetching forever.
                if (restarted) {
                    this.update({ page: null, limit, status: "error" });
                    return;
                }
                restarted = true;
                page = null;
                continue;
            }
            page = page
                ? { ...next, items: [...page.items, ...next.items] }
                : next;
        }
        this.update({ page, limit, status: "ready" });
    }
}

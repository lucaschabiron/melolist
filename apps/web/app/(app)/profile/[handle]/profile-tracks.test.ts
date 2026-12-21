import { expect, test } from "bun:test";
import { ProfileTracks, type TrackPage } from "./profile-tracks";

function page(offset: number, total = 1247, revision = "v1"): TrackPage {
    return {
        revision,
        total,
        items: Array.from({ length: Math.min(100, total - offset) }, (_, i) => {
            const id = revision + "-" + (offset + i + 1);
            return {
                id,
                recordingId: id,
                title: id,
                rating: 8,
                lengthMs: null,
                releaseGroup: {
                    title: "—",
                    primaryArtistCredit: "",
                    year: null,
                },
            };
        }),
    };
}

test("Top 500 replaces a stale prefix instead of mixing two versions of the list", async () => {
    const tracks = new ProfileTracks(page(0), async (offset) =>
        page(offset, 1247, "v2"),
    );
    await tracks.show(500);
    const { page: loaded } = tracks.snapshot();
    expect(loaded?.items[0]?.id).toBe("v2-1");
    expect(loaded?.items.at(-1)?.id).toBe("v2-500");
    expect(loaded?.items).toHaveLength(500);
});

test("rechecking access discards every cached track and ignores late replies", async () => {
    const pending = Promise.withResolvers<TrackPage>();
    const tracks = new ProfileTracks(page(0), async (offset) =>
        offset === 0 ? "denied" : pending.promise,
    );
    const loading = tracks.show(500);
    await tracks.refresh();
    pending.resolve(page(100));
    await loading;
    expect(tracks.snapshot()).toMatchObject({ page: null, status: "denied" });
});

test("Top 500 keeps completed pages after a failure, retries at 301 and reuses them across views", async () => {
    let offline = false,
        failed = false;
    const tracks = new ProfileTracks(page(0), async (offset) => {
        if (offline || (failed && offset < 300)) return "error";
        if (offset === 300 && !failed) {
            failed = true;
            return "error";
        }
        return page(offset);
    });
    const lengths: number[] = [];
    const unsubscribe = tracks.subscribe(() =>
        lengths.push(tracks.snapshot().page?.items.length ?? 0),
    );
    await tracks.show(500);
    expect(lengths).toContain(200);
    expect(tracks.snapshot().status).toBe("error");
    expect(tracks.snapshot().page?.items).toHaveLength(300);
    await tracks.show(500);
    offline = true;
    await tracks.show(100);
    await tracks.show(500);
    expect(tracks.snapshot().status).toBe("ready");
    expect(tracks.snapshot().page?.total).toBe(1247);
    expect(tracks.snapshot().page?.items).toHaveLength(500);
    expect(tracks.snapshot().page?.items[300]?.id).toBe("v1-301");
    unsubscribe();
});

test("a failed first page can be retried and an empty profile is a successful read", async () => {
    const tracks = new ProfileTracks("error", async () => page(0, 0));
    expect(tracks.snapshot().status).toBe("error");
    await tracks.show(100);
    expect(tracks.snapshot()).toMatchObject({
        status: "ready",
        page: { total: 0, items: [] },
    });
});

test("Top 500 ends on the last available track, including exact pages", async () => {
    for (const n of [99, 100, 101, 200, 499, 500, 501]) {
        const tracks = new ProfileTracks(page(0, n), async (offset) =>
            offset >= n ? "error" : page(offset, n),
        );
        await tracks.show(500);
        expect(tracks.snapshot().status).toBe("ready");
        expect(tracks.snapshot().page?.items).toHaveLength(n === 501 ? 500 : n);
    }
});

test("focus refresh keeps a complete list until its revision changes", async () => {
    let revision = "a";
    let offline = false;
    const tracks = new ProfileTracks(page(0, 101, revision), async (offset) =>
        offline && offset > 0 ? "error" : page(offset, 101, revision),
    );
    await tracks.show(500);
    offline = true;
    await tracks.refresh();
    expect(tracks.snapshot().status).toBe("ready");
    expect(tracks.snapshot().page?.items.at(-1)?.id).toBe("a-101");
    offline = false;
    revision = "b";
    await tracks.refresh();
    expect(tracks.snapshot().page?.items[0]?.id).toBe("b-1");
    expect(tracks.snapshot().page?.items.at(-1)?.id).toBe("b-101");
});

test("continuous rating changes stop with a retry instead of a mixed list", async () => {
    let version = 1;
    const tracks = new ProfileTracks(page(0), async (offset) =>
        page(offset, 500, "v" + ++version),
    );
    await tracks.show(500);
    expect(tracks.snapshot()).toMatchObject({ page: null, status: "error" });
});
test("restoring Top 500 validates access before reading beyond the first page", async () => {
    const offsets: number[] = [];
    const tracks = new ProfileTracks(page(0, 112), async (offset) => {
        offsets.push(offset);
        return page(offset, 112, "v2");
    });
    const restore = tracks.restore(500);
    expect(tracks.snapshot().status).toBe("checking");
    expect(offsets).toEqual([0]);
    await restore;
    expect(offsets).toEqual([0, 100]);
    expect(tracks.snapshot().page?.items[104]?.recordingId).toBe("v2-105");
});

test("restoring a profile with revoked access never fetches a second page", async () => {
    const offsets: number[] = [];
    const tracks = new ProfileTracks(page(0, 112), async (offset) => {
        offsets.push(offset);
        return "denied";
    });
    await tracks.restore(500);
    expect(offsets).toEqual([0]);
    expect(tracks.snapshot()).toMatchObject({ page: null, status: "denied" });
});

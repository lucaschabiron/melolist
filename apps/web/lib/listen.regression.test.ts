import { afterEach, expect, mock, test } from "bun:test";

// Render the home pick and its portal without a browser. Keep hook values
// across renders of the same component at the same position and key.
type Props = {
    children?: unknown;
    onClick?: () => Promise<void>;
    close?: () => void;
    href?: string;
    role?: string;
    "aria-haspopup"?: string;
    "aria-busy"?: boolean;
    "aria-label"?: string;
};
type Element = {
    type: string | ((props: Props) => unknown);
    props: Props;
    key?: string;
};
const jsx = (type: Element["type"], props: Props, key?: string) => ({
    type,
    props,
    key,
});
const runtime = () => ({ jsx, jsxs: jsx, jsxDEV: jsx, Fragment: "fragment" });
mock.module("react/jsx-runtime", runtime);
mock.module("react/jsx-dev-runtime", runtime);

let slots: unknown[];
let cursor: number;
function state(initial: unknown) {
    const values = slots;
    const i = cursor++;
    if (i === values.length) values.push(initial);
    return [
        values[i],
        (next: unknown) => {
            values[i] = typeof next === "function" ? next(values[i]) : next;
        },
    ];
}
const noop = () => {};
mock.module("react", () => ({
    useState: state,
    useRef: (current: unknown) => state({ current })[0],
    useEffect: noop,
    useLayoutEffect: noop,
    useCallback: noop,
}));
mock.module("react-dom", () => ({ createPortal: (child: unknown) => child }));
mock.module("next/navigation", () => ({ useRouter: noop }));
mock.module("next/link", () => ({ default: "link" }));
mock.module("../app/_ui/page", () => ({ Main: "main" }));
mock.module("../app/_ui/artwork", () => ({ Avatar: "img", CoverArt: "img" }));
mock.module("../app/_ui/controls", () => ({
    Button: "button",
    PageTitle: "h1",
    RetryNotice: "p",
    EmptyState: "p",
}));
mock.module("../app/_ui/icons", () => ({ Icon: "svg" }));
mock.module("../app/_ui/dialog", () => ({ Modal: "dialog" }));
mock.module("../app/(app)/albums/[mbid]/album-client", () => ({
    addToQueue: noop,
    getAlbum: noop,
    request: noop,
    updateLibrary: noop,
}));
mock.module("../app/(app)/library/listen-editor", () => ({ ListenSaved: noop }));
mock.module("../app/(app)/library/actions", () => ({ AlbumActions: noop }));
mock.module("../app/(app)/interactions", () => ({ Interactions: noop }));
mock.module("../app/streaming/use-service", () => ({
    useStreamingService: () => "ask",
}));
mock.module("./config", () => ({ apiBaseUrl: "https://catalog.invalid/" }));
mock.module("../app/streaming/listen.module.css", () => ({ default: {} }));
mock.module("../app/(app)/home.module.css", () => ({ default: {} }));

// Keep this test self-contained so it can also run against the original HomeView.
const { HomeView } = await import("../app/(app)/home-view");
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
const originalFetch = globalThis.fetch;

function resetHome() {
    globalThis.fetch = originalFetch;
    if (originalDocument)
        Object.defineProperty(globalThis, "document", originalDocument);
    else Reflect.deleteProperty(globalThis, "document");
}

function home() {
    Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: { body: {} },
    });
    const requests: {
        path: string;
        resolve: (response: Response) => void;
    }[] = [];
    Object.assign(globalThis, {
        fetch: (url: URL) =>
            new Promise<Response>((resolve) => {
                requests.push({ path: url.pathname, resolve });
            }),
    });
    const props = {
        handle: "listener",
        initialFeed: { scope: "following", items: [] },
        dashboard: {
            summary: {},
            reviews: [],
            listening: ["a", "b"].map((mbid) => ({
                releaseGroup: { mbid, title: "Record " + mbid },
            })),
        },
        discovery: null,
    };
    const instances = new Map<string, unknown[]>();
    function render() {
        const nodes: Props[] = [];
        function visit(node: unknown, path: string): void {
            if (Array.isArray(node))
                return node.forEach((child, i) => visit(child, path + "/" + i));
            if (!node || typeof node !== "object") return;
            const { type, props, key } = node as Element;
            if (typeof type === "function") {
                const id = path + "/" + type.name + "/" + key;
                slots = instances.get(id) ?? [];
                instances.set(id, slots);
                cursor = 0;
                visit(type(props), id);
            } else {
                nodes.push(props);
                visit(props.children, path);
            }
        }
        visit({ type: HomeView, props }, "");
        return nodes;
    }
    function show() {
        return render().find((p) => p["aria-haspopup"] === "dialog")!.onClick!();
    }
    function open(id: string) {
        const index = requests.length;
        const pending = show();
        const request = requests[index];
        expect(request?.path).toBe("/catalog/public/listen/album/" + id);
        return (response: Response) => {
            request!.resolve(response);
            return pending;
        };
    }
    return {
        open,
        show,
        close: () => render().find((p) => p.close)!.close!(),
        another: () =>
            render().find((p) => p.children === "Pick another")!.onClick!(),
        count: () => requests.length,
        status: () => render().find((p) => p.role === "status")?.children,
        busy: () => render().find((p) => "aria-busy" in p)?.["aria-busy"],
        links: () =>
            render()
                .filter((p) => p.href && p["aria-label"])
                .map((p) => p.href),
    };
}

afterEach(resetHome);

for (const outcome of ["success", "failure"]) {
    test("Pick another keeps B usable after A's late " + outcome, async () => {
        const view = home();
        const finishA = view.open("a");
        view.close();
        expect(view.status()).toBe(undefined);
        view.another();
        const finishB = view.open("b");
        expect(view.busy()).toBe(true);
        expect(view.links()).toEqual([]);
        await finishB(Response.json({ apple: "222", tidal: "333" }));
        const links = view.links();
        expect(links).toContain("https://music.apple.com/album/222");
        expect(links).toContain("https://tidal.com/browse/album/333");
        expect(view.busy()).toBe(false);

        await finishA(
            outcome === "success"
                ? Response.json({ apple: "111" })
                : new Response(null, { status: 503 }),
        );
        expect(view.links()).toEqual(links);
        expect(view.busy()).toBe(false);
        expect(view.status()).toBe("Editions may vary by service.");
        expect(view.count()).toBe(2);
    });
}

test("Pick another keeps B usable when A is already reading its response", async () => {
    const view = home();
    let finishBody!: () => void;
    const response = new Response();
    const reading = new Promise<void>((started) => {
        Object.assign(response, {
            json: () =>
                new Promise((resolve) => {
                    finishBody = () => resolve({ apple: "111" });
                    started();
                }),
        });
    });
    const pendingA = view.open("a")(response);
    await reading;
    view.close();
    view.another();
    await view.open("b")(Response.json({ apple: "222" }));
    expect(view.links()).toContain("https://music.apple.com/album/222");

    finishBody();
    await pendingA;
    expect(view.links()).toContain("https://music.apple.com/album/222");
    expect(view.busy()).toBe(false);
    expect(view.count()).toBe(2);
});

test("A completing first leaves B waiting only for its own links", async () => {
    const view = home();
    const finishA = view.open("a");
    view.close();
    view.another();
    const finishB = view.open("b");

    await finishA(Response.json({ apple: "111" }));
    expect(view.links()).toEqual([]);
    expect(view.busy()).toBe(true);
    await finishB(Response.json({ apple: "222" }));
    expect(view.links()).toContain("https://music.apple.com/album/222");
    expect(view.busy()).toBe(false);
    expect(view.count()).toBe(2);
});

test("Returning to a cached album also supersedes the pending pick", async () => {
    const view = home();
    await view.open("a")(Response.json({ apple: "111" }));
    view.close();
    view.another();
    const finishB = view.open("b");
    view.close();
    view.another();
    await view.show();
    expect(view.count()).toBe(2);

    await finishB(Response.json({ apple: "222" }));
    expect(view.links()).toContain("https://music.apple.com/album/111");
    expect(view.busy()).toBe(false);
});

test("Listen on enables direct links and searches as soon as the album loads", async () => {
    const view = home();
    const finish = view.open("a");
    expect(view.busy()).toBe(true);
    expect(view.status()).toBe("Finding direct links…");
    expect(view.links()).toEqual([]);

    await finish(Response.json({ apple: "111" }));
    expect(view.busy()).toBe(false);
    expect(view.links()).toContain("https://music.apple.com/album/111");
    expect(view.links()).toContain("https://open.spotify.com/search/Record%20a");
});

test("Reopening a failed pick retries and replaces searches with direct links", async () => {
    const view = home();
    view.another();
    await view.open("b")(new Response(null, { status: 503 }));
    expect(view.busy()).toBe(false);
    expect(view.links()).toContain(
        "https://music.apple.com/search?term=Record%20b",
    );

    view.close();
    const retry = view.open("b");
    expect(view.count()).toBe(2);
    await retry(Response.json({ apple: "222" }));
    expect(view.busy()).toBe(false);
    expect(view.links()).toContain("https://music.apple.com/album/222");
});

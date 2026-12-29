import { expect, mock, test } from "bun:test";

// Render the overlay between user events. Run lookup effects on demand.
type ElementNode = {
    type: string | ((props: ElementNode["props"]) => ElementNode);
    props: {
        children?: unknown;
        href?: string;
        ref?: { current: unknown };
        onClick?: () => void;
        onChange?: (event: { target: { value: string } }) => void;
        onKeyDown?: (event: unknown) => void;
    };
};

let cursor = 0;
const slots: unknown[] = [];
const effects: (() => void)[] = [];
function useState(initial: unknown) {
    const index = cursor++;
    if (index >= slots.length) slots.push(initial);
    return [slots[index], (value: unknown) => (slots[index] = value)];
}
function useEffect(effect: () => void, deps: unknown[]) {
    const index = cursor++;
    const previous = slots[index] as unknown[] | undefined;
    if (!previous || deps.some((value, i) => value !== previous[i]))
        effects.push(effect);
    slots[index] = deps;
}
const jsx = (type: ElementNode["type"], props: ElementNode["props"]) => ({
    type,
    props,
});
const runtime = () => ({ jsx, jsxs: jsx, jsxDEV: jsx, Fragment: "fragment" });
mock.module("react/jsx-dev-runtime", runtime);
mock.module("react/jsx-runtime", runtime);
mock.module("react", () => ({
    useState,
    useRef: (current: unknown) => ({ current }),
    useEffect,
    useLayoutEffect: () => {},
}));
mock.module("next/navigation", () => ({ usePathname: () => "/library" }));
mock.module("next/link", () => ({ default: "a" }));
mock.module("./config", () => ({ apiBaseUrl: "https://example.invalid/" }));
mock.module("../app/_ui/dialog", () => ({ Dialog: "dialog" }));
mock.module("../app/_ui/icons", () => ({ Icon: "svg" }));
mock.module("../app/_ui/artwork", () => ({ CoverArt: "img" }));
mock.module("../app/(app)/search-overlay.module.css", () => ({ default: {} }));

const { SearchOverlay } = await import("../app/(app)/search-overlay");

function render() {
    cursor = 0;
    effects.length = 0;
    const elements: ElementNode[] = [];
    function visit(child: unknown): void {
        if (Array.isArray(child)) return child.forEach(visit);
        if (!child || typeof child !== "object") return;
        const node = child as ElementNode;
        if (typeof node.type === "function") {
            visit(node.type(node.props));
            return;
        }
        elements.push(node);
        visit(node.props.children);
    }
    visit(SearchOverlay({}));
    return elements;
}

function search(category: string, value: string) {
    slots.length = 0;
    render().find((node) => node.type === "button")!.props.onClick!();
    render().find((node) => node.props.children === category)!.props.onClick!();
    render().find((node) => node.type === "input")!.props.onChange!({
        target: { value },
    });
    return render();
}

for (const [label, filter] of [
    ["Albums", "albums"],
    ["Artists", "artists"],
    ["Tracks", "songs"],
] as const) {
    test(label + " links directly to the same search in Discover", () => {
        const nodes = search(label, "  Écho & Brume + #2  ");
        const links = nodes.filter((node) => node.type === "a");
        expect(links.map((link) => link.props.href)).toEqual([
            "/discover?q=%C3%89cho%20%26%20Brume%20%2B%20%232&type=" + filter,
        ]);
    });
}

function stubGlobal(name: string, value: unknown) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    return () => {
        if (previous) Object.defineProperty(globalThis, name, previous);
        else Reflect.deleteProperty(globalThis, name);
    };
}

async function respond(data: unknown) {
    const timers: (() => Promise<void>)[] = [];
    const restoreWindow = stubGlobal("window", {
        setTimeout: (callback: () => Promise<void>) => timers.push(callback),
    });
    const restoreFetch = stubGlobal("fetch", async () => Response.json(data));
    try {
        for (const effect of effects) effect();
        await Promise.all(timers.map((timer) => timer()));
        return render();
    } finally {
        restoreFetch();
        restoreWindow();
    }
}

function pressEnter(nodes: ElementNode[]) {
    const input = nodes.find((node) => node.type === "input")!;
    input.props.ref!.current = input;
    const clicks: string[] = [];
    const links = nodes
        .filter((node) => node.type === "a")
        .map(({ props }) => ({ click: () => clicks.push(props.href!) }));
    const restoreDocument = stubGlobal("document", { activeElement: input });
    try {
        nodes.find((node) => node.type === "dialog")!.props.onKeyDown!({
            key: "Enter",
            nativeEvent: {},
            target: input,
            currentTarget: { querySelectorAll: () => links },
            preventDefault() {},
        });
        return clicks;
    } finally {
        restoreDocument();
    }
}

test("Enter in the field does not follow Discover while Top is loading", () => {
    const nodes = search("Top", "Fictional Tide");
    expect(nodes.filter((node) => node.type === "a")).toHaveLength(1);
    expect(pressEnter(nodes)).toEqual([]);
});

test("Enter ignores Discover after an empty category response", async () => {
    search("Tracks", "Fictional Tide");
    const nodes = await respond({ artists: [], releaseGroups: [], songs: [] });
    expect(nodes.filter((node) => node.type === "h2")).toHaveLength(1);
    expect(nodes.filter((node) => node.type === "a")).toHaveLength(1);
    expect(pressEnter(nodes)).toEqual([]);
});

test("Enter opens the first visible result, including in profile searches", async () => {
    search("Artists", "Fictional Tide");
    const artists = await respond({
        artists: [
            { mbid: "first", name: "Fictional Tide" },
            { mbid: "next", name: "Fictional Tide Quartet" },
        ],
        releaseGroups: [],
    });
    expect(pressEnter(artists)).toEqual(["/artists/first"]);
    search("Top", "@tide_77");
    const profiles = await respond({
        users: [{ handle: "tide_77", imageUrl: null, bio: null }],
    });
    expect(profiles.filter((node) => node.type === "a")).toHaveLength(1);
    expect(pressEnter(profiles)).toEqual(["/profile/tide_77"]);
});

test("profile and short searches have no Discover link", () => {
    for (const nodes of [
        search("Listeners", "tide_77"),
        search("Albums", "@tide_77"),
        search("Tracks", "a"),
    ]) {
        expect(nodes.filter((node) => node.type === "a")).toHaveLength(0);
    }
});

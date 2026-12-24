import { expect, mock, test } from "bun:test";
import { catalogKey } from "../app/(app)/catalog-key";
import type {
    Edition,
    LibraryUpdate,
} from "../app/(app)/albums/[mbid]/album-data";

// Run the actual dialog and its child components without a browser. Keep hook
// values between renders and dispatch events only through rendered controls.
const state: unknown[] = [];
let cursor = 0;
mock.module("react", () => ({
    useState(initial: unknown) {
        const index = cursor++;
        if (!(index in state))
            state[index] = typeof initial === "function" ? initial() : initial;
        return [state[index], (value: unknown) => (state[index] = value)];
    },
    useRef: (current: unknown) => ({ current }),
    useEffect: () => {},
}));

type Props = {
    children?: unknown;
    value?: string;
    disabled?: boolean;
    open?: boolean;
    "aria-label"?: string;
    "aria-disabled"?: boolean;
    role?: string;
    onClick?: () => Promise<void> | void;
    onToggle?: (event: { currentTarget: { open: boolean } }) => void;
    onChange?: (event: { target: { value: string } }) => void;
};
function jsx(type: string | ((props: Props) => unknown), props: Props) {
    return typeof type === "function" ? type(props) : { type, props };
}
const runtime = () => ({ jsx, jsxs: jsx, jsxDEV: jsx, Fragment: "fragment" });
mock.module("react/jsx-runtime", runtime);
mock.module("react/jsx-dev-runtime", runtime);
mock.module("../app/_ui/controls", () => ({ Button: "button" }));
mock.module("../app/_ui/dialog", () => ({ Modal: "dialog" }));
mock.module("../app/_ui/confirmation", () => ({ useConfirmation: () => ({}) }));
mock.module("../app/_ui/rating", () => ({ RatingEditor: "rating" }));
mock.module("../app/(app)/albums/[mbid]/album-primitives", () => ({
    Share: "share",
}));
mock.module("../app/(app)/albums/[mbid]/album-client", () => ({
    getAlbum: () => {
        throw new Error("Unexpected album lookup");
    },
}));
mock.module("../app/(app)/library/actions.module.css", () => ({ default: {} }));
const { AlbumActions } = await import("../app/(app)/library/actions");

const first = {
    id: "11111111-1234-4123-8123-000000000001",
    musicbrainzId: "aaaaaaaa-1234-4123-8123-000000000011",
    title: "Glass Station",
    country: "FR",
    releaseDate: "2013-04-04",
    formats: ["CD"],
    status: "official",
    trackCount: 9,
};
const second = {
    ...first,
    id: "22222222-1234-4123-8123-000000000002",
    musicbrainzId: "bbbbbbbb-1234-4123-8123-000000000022",
};
const copies = { vinyl: 0, cd: 2, cassette: 0, digital: 0, other: 0 };

function collection(item: LibraryUpdate, selected: Edition = second) {
    state.length = 0;
    const writes: LibraryUpdate[] = [];
    let closed = false;
    let fail = false;
    function render() {
        cursor = 0;
        const elements: { type: string; props: Props; text: string }[] = [];
        function visit(node: unknown): string {
            if (Array.isArray(node)) return node.map(visit).join("");
            if (!node || typeof node === "boolean") return "";
            if (typeof node !== "object") return String(node);
            const { type, props } = node as { type: string; props: Props };
            const text = visit(props.children).trim();
            elements.push({ type, props, text });
            return text;
        }
        visit(
            AlbumActions({
                albumPage: true,
                mbid: "33333333-1234-4123-8123-000000000003",
                title: first.title,
                editions: [first, second],
                selectedEdition: catalogKey(selected),
                item,
                save: async (fields) => {
                    writes.push(fields);
                    if (fail) throw new Error("409");
                },
                close: () => {
                    closed = true;
                },
            }),
        );
        return elements;
    }
    function click(label: string, index = 0) {
        const buttons = render().filter(
            (e) =>
                e.type === "button" &&
                (e.props["aria-label"] ?? e.text).startsWith(label),
        );
        expect(buttons.length).toBeGreaterThan(index);
        const button = buttons[index]!.props;
        expect(button.disabled).not.toBe(true);
        expect(button["aria-disabled"]).not.toBe(true);
        return button.onClick!();
    }
    click("Collection");
    const details = render().find((e) => e.type === "details");
    if (details && !details.props.open)
        details.props.onToggle!({ currentTarget: { open: true } });
    const selects = () => render().filter((e) => e.type === "select");
    return {
        writes,
        click,
        values: () => selects().map((e) => e.props.value),
        option: (value: string) =>
            render().find((e) => e.type === "option" && e.props.value === value)
                ?.text,
        shortcuts: () =>
            render().filter(
                (e) => e.type === "button" && e.text === "Use displayed edition",
            ),
        correct: (i: number, value: string) =>
            selects()[i]!.props.onChange!({ target: { value } }),
        closed: () => closed,
        alerts: () => render().filter((e) => e.props.role === "alert"),
        setFailure: (value: boolean) => {
            fail = value;
        },
    };
}

test("adding a first CD offers the displayed pressing immediately", async () => {
    const form = collection({});
    expect(form.shortcuts()).toHaveLength(0);
    form.click("Add CD");
    expect(form.values()).toEqual([""]);
    form.click("Use displayed edition for CD copy 1");
    expect(form.values()).toEqual([second.id]);
    await form.click("Save collection");
    expect(form.writes).toEqual([
        { copies: { ...copies, cd: 1 }, copyEditions: { cd: [second.id] } },
    ]);
});

test("the displayed pressing can be saved on CD copy 2 and reopened without a search", async () => {
    const form = collection({ copies, copyEditions: { cd: [first.id] } });
    expect(form.values()).toEqual([first.id, ""]);
    form.click("Use displayed edition", 1);
    expect(form.values()).toEqual([first.id, second.id]);
    expect(form.writes).toHaveLength(0);
    await form.click("Save collection");
    expect(form.writes).toEqual([
        { copies, copyEditions: { cd: [first.id, second.id] } },
    ]);
    expect(form.closed()).toBe(true);
    const reopened = collection(form.writes[0]!);
    expect(reopened.values()).toEqual([first.id, second.id]);
    expect(reopened.option(second.id)).toContain("Displayed");
    expect(reopened.option(second.id)).toContain(second.id.slice(0, 8));
});

test("switching tracklists and cancelling leaves both saved copies untouched", () => {
    const item = {
        copies,
        copyEditions: { cd: [first.id, second.id] },
        rating: 7.5,
        heard: true,
        listenedAt: "2025-01-02",
    };
    const form = collection(item, first);
    expect(form.values()).toEqual([first.id, second.id]);
    form.click("Use displayed edition", 1);
    expect(form.values()).toEqual([first.id, first.id]);
    form.click("Cancel");
    expect(form.closed()).toBe(true);
    expect(form.writes).toHaveLength(0);
    expect(collection(item, first).values()).toEqual([first.id, second.id]);
    expect(item.rating).toBe(7.5);
    expect(item.listenedAt).toBe("2025-01-02");
});

test("a rejected save keeps the choice editable and allows retry", async () => {
    const form = collection({ copies: { ...copies, cd: 1 } });
    form.click("Use displayed edition");
    form.setFailure(true);
    await form.click("Save collection");
    expect(form.closed()).toBe(false);
    expect(form.alerts()).toHaveLength(1);
    expect(form.values()).toEqual([second.id]);
    form.correct(0, first.id);
    expect(form.values()).toEqual([first.id]);
    form.click("Use displayed edition");
    form.setFailure(false);
    await form.click("Save collection");
    expect(form.writes).toHaveLength(2);
    expect(form.writes[1]?.copyEditions).toEqual({ cd: [second.id] });
    expect(form.closed()).toBe(true);
});

test("an unknown selection leaves manual edition choice available", () => {
    const form = collection(
        { copies: { ...copies, cd: 1 } },
        { ...second, id: null },
    );
    expect(form.shortcuts()).toHaveLength(0);
    form.correct(0, first.id);
    expect(form.values()).toEqual([first.id]);
    form.correct(0, "");
    expect(form.values()).toEqual([""]);
});

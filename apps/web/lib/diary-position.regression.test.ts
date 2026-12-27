import { expect, test } from "bun:test";
import { restoreRow, rowPosition } from "../app/_ui/list-position";

function checkReturn(prefix: string) {
    let focused = "";
    let scroll = 7200;
    class Anchor {
        tabIndex = 0;
        id: string;
        pathname: string;
        top: number;
        constructor(number: number) {
            this.id = "listen-" + number;
            const album = number === 75 ? 2 : number;
            this.pathname = new URL(
                prefix + album,
                "https://example.test",
            ).pathname;
            this.top = number * 100;
        }
        closest(selector: string) {
            return selector.includes(`a[href^='${prefix}']`) ? this : null;
        }
        getAttribute() {
            return null;
        }
        getBoundingClientRect() {
            return { top: this.top - scroll };
        }
        focus() {
            focused = this.id;
        }
    }
    const links = () => Array.from({ length: 90 }, (_, i) => new Anchor(i + 1));
    const globals = {
        Element: Anchor,
        innerHeight: 800,
        window: {
            scrollBy(_x: number, y: number) {
                scroll += y;
            },
        },
    };
    const previous = Object.keys(globals).map((key) => ({
        key,
        descriptor: Object.getOwnPropertyDescriptor(globalThis, key),
    }));
    try {
        Object.assign(globalThis, globals);
        const point = rowPosition({
            target: links()[74],
            button: 0,
        } as unknown as Parameters<typeof rowPosition>[0]);
        scroll = 0;
        const rows = { querySelectorAll: links } as unknown as HTMLElement;
        if (point) restoreRow(rows, point);
        expect(focused).toBe("listen-75");
        expect(scroll).toBe(7200);
    } finally {
        for (const { key, descriptor } of previous) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else Reflect.deleteProperty(globalThis, key);
        }
    }
}

for (const prefix of ["/albums/", "/library?view=diary&album="])
    test(`return via ${prefix} focuses listen 75 at its old height`, () =>
        checkReturn(prefix));

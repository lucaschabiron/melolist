import { expect, test } from "bun:test";
import { diaryReturn, openAlbumDiary } from "./diary-navigation";

test("the full diary owns the loaded depth and the album starts independently", () => {
    const point = { id: "listen-75", path: "/library", top: 220 };
    const href = "/library?view=diary&album=record-a";
    const entries: { url: string; state: unknown }[] = [
        { url: "/library?view=diary", state: { existing: 1 } },
    ];
    const navigation = {
        get state() {
            return entries.at(-1)!.state;
        },
        replaceState(state: unknown) {
            entries.at(-1)!.state = state;
        },
        pushState(state: unknown, _title: string, url?: string | URL | null) {
            entries.push({ state, url: String(url) });
        },
    };
    openAlbumDiary(navigation, href, point, 90);
    expect(entries.at(-1)!.url).toBe(href);
    expect(diaryReturn(navigation.state)).toBe(null);
    entries.pop();
    expect(entries[0]!.state).toMatchObject({ existing: 1 });
    expect(diaryReturn(navigation.state)).toEqual({ point, count: 90 });
});

test("direct diary visits have no saved position or depth", () => {
    expect(diaryReturn(null)).toBe(null);
    expect(diaryReturn({})).toBe(null);
});

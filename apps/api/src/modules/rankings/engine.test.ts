import { expect, test } from "bun:test";
import { rank, nextPair, closePair, type Event, type Entry } from "./engine";

function entry(id: string, rating: number | null = null): Entry {
    return {
        id,
        rating,
        title: id,
        artist: "Artist",
        cover: null,
        album: id,
        year: null,
    };
}
const list = [entry("a", 80), entry("b", 78), entry("c"), entry("d", 0)];
const win: Event = { action: "win", itemId: "b", otherId: "a" };
test("ratings seed a stable order and votes do not mutate them", () => {
    const original = rank(list, []);
    expect(original.map((e) => e.id)).toEqual(["a", "b", "c", "d"]);
    expect(rank(list, [win])[0]!.id).toBe("b");
    expect(rank(list, [{ ...win, action: "skip" }])).toEqual(original);
    const tie = rank(list, [{ ...win, action: "tie" }]);
    expect(tie[0]!.score).toBeLessThan(original[0]!.score);
    expect(tie[1]!.score).toBeGreaterThan(original[1]!.score);
    expect(rank(list, [])).toEqual(original);
    const active = list.slice(1);
    expect(rank(active, [win])).toEqual(rank(active, []));
});
test("manual positions survive duels, ties between placements and a smaller library", () => {
    const fixed: Event[] = [{ action: "move", itemId: "d", position: 1 }, win];
    const rows = rank(list, fixed);
    expect(rows[0]!.id).toBe("d");
    expect(nextPair(rows, fixed, 10)!.some((r) => r.manual)).toBe(false);
    expect(rank(list, [...fixed, { action: "release", itemId: "d" }])).toEqual(
        rank(list, [win]),
    );
    fixed.push({ action: "move", itemId: "b", position: 1 });
    expect(
        rank(list, fixed)
            .slice(0, 2)
            .map((r) => r.id),
    ).toEqual(["b", "d"]);
    expect(nextPair(rank(list.slice(1), fixed), fixed, 10)).toBeNull();
    expect(
        rank(list.slice(1), [{ action: "move", itemId: "c", position: 4 }]).at(
            -1,
        )?.id,
    ).toBe("c");
});
test("a large library gets fresh duels and undo replays the previous pair", () => {
    const tracks = Array.from({ length: 5000 }, (_, i) => entry(String(i)));
    const events: Event[] = [];
    const pairs = new Set<string>();
    for (let i = 0; i < 12; i++) {
        const rows = rank(tracks, events);
        const pair = nextPair(rows, events, 500)!;
        pairs.add(
            pair
                .map((e) => e.id)
                .sort()
                .join("/"),
        );
        events.push({ action: "win", itemId: pair[0].id, otherId: pair[1].id });
    }
    expect(pairs.size).toBe(12);
    const last = events.pop()!;
    expect(nextPair(rank(tracks, events), events, 500)![0].id).toBe(
        last.itemId,
    );
});

test("quick comparisons prefer close imports, respect fixed positions and distinguish zero from unrated", () => {
    const entries = [
        entry("a", 90),
        entry("b", 90),
        entry("c", 89),
        entry("d", 85),
        entry("e", 0),
        entry("f", null),
    ];
    const rows = rank(entries, []);
    const pair = (ids: string[]) => closePair(rows, ids)?.map((r) => r.id);
    expect(pair([])).toEqual(["a", "b"]);
    expect(pair(["c", "d"])).toEqual(["c", "d"]);
    expect(pair(["c"])).toContain("c");
    expect(closePair(rows.slice(4), [])).toBeNull();
    expect(
        closePair(
            rank(entries, [{ action: "move", itemId: "a", position: 1 }]),
            [],
        )?.map((r) => r.id),
    ).toEqual(["b", "c"]);
    expect(
        closePair(rank([entry("a", 0), entry("b", 0)], []), [])?.[0].rating,
    ).toBe(0);
    expect(
        closePair(rank([entry("a", 85), entry("b", 65)], []), []),
    ).toBeNull();
});

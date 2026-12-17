import { expect, test } from "bun:test";
import { rank, nextPair, type Event, type Entry } from "./engine";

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

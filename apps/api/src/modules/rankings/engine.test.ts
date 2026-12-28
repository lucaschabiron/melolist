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
    expect(nextPair(rows, fixed)!.some((r) => r.manual)).toBe(false);
    expect(rank(list, [...fixed, { action: "release", itemId: "d" }])).toEqual(
        rank(list, [win]),
    );
    fixed.push({ action: "move", itemId: "b", position: 1 });
    expect(
        rank(list, fixed)
            .slice(0, 2)
            .map((r) => r.id),
    ).toEqual(["b", "d"]);
    expect(nextPair(rank(list.slice(1), fixed), fixed)).toBeNull();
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
        const pair = nextPair(rows, events)!;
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
    expect(nextPair(rank(tracks, events), events)![0].id).toBe(last.itemId);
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

test("the least compared entries get priority even at the bottom of the board", () => {
    const rows = rank(
        Array.from({ length: 240 }, (_, i) => entry(String(i))),
        [],
    ).map((r) => ({ ...r, plays: 8 }));
    rows[239]!.plays = 1;
    rows[238]!.plays = 2;
    rows[237]!.plays = 0;
    rows[237]!.manual = true;
    const pair = nextPair(rows, [])!;
    expect(pair.map((r) => r.rank).sort()).toEqual([239, 240]);
    const skipped: Event[] = [
        { action: "skip", itemId: pair[0].id, otherId: pair[1].id },
    ];
    expect(nextPair(rows, skipped)!.every((r) => r.rank < 238)).toBe(true);
    expect(nextPair(rows, [])).toEqual(pair);
});

test("coverage comes first, then close duels favor the top without a spike at #100", () => {
    const entries = Array.from({ length: 200 }, (_, i) => entry(String(i)));
    const history: Event[] = [];
    const play = () => {
        const [a, b] = nextPair(rank(entries, history), history)!;
        history.push({ action: "tie", itemId: a.id, otherId: b.id });
        return [a.rank, b.rank] as const;
    };
    for (let i = 0; i < 330; i++) play();
    expect(rank(entries, history).every((r) => r.plays >= 3)).toBe(true);

    const counts = Array<number>(10).fill(0);
    let close = 0;
    for (let i = 0; i < 400; i++) {
        const [a, b] = play();
        if (Math.abs(a - b) <= 10) close++;
        for (const pos of [a, b]) counts[Math.floor((pos - 1) / 20)]!++;
    }
    expect(close).toBeGreaterThan(300);
    expect(counts[0]!).toBeGreaterThan(2 * counts[4]!);
    expect(counts[0]!).toBeGreaterThan(2 * counts[5]!);
    expect(Math.min(...counts)).toBeGreaterThan(0);
});

test("small boards exhaust fresh pairs before repeating one, even with skips", () => {
    for (let size = 2; size <= 6; size++) {
        const rows = rank(
            Array.from({ length: size }, (_, i) => entry(String(i))),
            [],
        );
        const events: Event[] = [];
        const pairs = new Set<string>();
        const possible = (size * (size - 1)) / 2;
        for (let i = 0; i < Math.min(13, possible); i++) {
            const [a, b] = nextPair(rows, events)!;
            pairs.add([a.id, b.id].sort().join("/"));
            events.push({ action: "skip", itemId: a.id, otherId: b.id });
        }
        expect(pairs.size).toBe(events.length);
        expect(nextPair(rows, events)).not.toBeNull();
    }
});

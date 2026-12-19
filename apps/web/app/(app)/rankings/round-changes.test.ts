import { expect, test } from "bun:test";
import { rank, type Entry, type Event } from "@melolist/api/rankings";
import { roundChanges, headlineMove } from "./round-changes";

test("round recap follows comparisons still in history and preserves manual positions", () => {
    const entries: Entry[] = ["a", "b", "c"].map((id, i) => ({
        id,
        rating: 80 - i,
        title: id,
        artist: "Artist",
        cover: null,
        album: id,
        year: null,
    }));
    const vote: Event = { action: "win", itemId: "b", otherId: "a" };
    const fixed: Event = { action: "move", itemId: "c", position: 1 };
    const changes = (events: Event[], size = 1) =>
        roundChanges(entries, events, rank(entries, events), size);
    expect(changes([vote])[0]).toEqual({ id: "b", title: "b", from: 2, to: 1 });
    expect(changes([vote, fixed])[0]).toEqual({
        id: "b",
        title: "b",
        from: 3,
        to: 2,
    });
    const skip: Event = { ...vote, action: "skip" };
    expect(changes([vote, skip])).toEqual([]);
    expect(changes([vote, skip], 2)).toEqual(changes([vote]));
    expect(changes([])).toEqual([]);
    expect(entries[1]?.rating).toBe(79);
});

test("the result features a top-ten entry, a new leader or the biggest rise, in that order", () => {
    const move = (from: number, to: number) => ({
        id: String(to),
        title: "Test",
        from,
        to,
    });
    const leader = move(2, 1),
        top = move(11, 10),
        climb = move(32, 16),
        fall = move(1, 32);
    expect(headlineMove([leader, top, climb, fall])).toEqual(top);
    expect(headlineMove([leader, climb, fall])).toEqual(leader);
    expect(headlineMove([move(5, 4), fall, climb])).toEqual(climb);
    expect(headlineMove([])).toBeUndefined();
});

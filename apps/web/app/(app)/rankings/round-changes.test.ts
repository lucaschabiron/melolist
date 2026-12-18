import { expect, test } from "bun:test";
import { rank, type Entry, type Event } from "@melolist/api/rankings";
import { roundChanges } from "./round-changes";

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

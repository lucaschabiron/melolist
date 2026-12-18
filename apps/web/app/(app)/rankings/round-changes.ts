import { rank, type Entry, type Event, type Row } from "@melolist/api/rankings";

// Remove only comparisons in this round. Keep manual placements fixed,
// including those made mid-round. Undone votes are absent from history.
export function roundChanges(
    entries: Entry[],
    history: Event[],
    current: Row[],
    size: number,
) {
    let count = 0;
    const before = history
        .slice()
        .reverse()
        .filter((e) => !("otherId" in e) || ++count > size)
        .reverse();
    const previous = new Map(
        rank(entries, before).map((row) => [row.id, row.rank]),
    );
    return current.flatMap((row) => {
        const from = previous.get(row.id);
        return from && from !== row.rank
            ? [{ id: row.id, title: row.title, from, to: row.rank }]
            : [];
    });
}

export function headlineMove(changes: ReturnType<typeof roundChanges>) {
    return (
        changes.find((m) => m.from > 10 && m.to <= 10) ??
        changes.find((m) => m.to === 1) ??
        changes.reduce<(typeof changes)[number] | undefined>(
            (best, m) =>
                !best || m.from - m.to > best.from - best.to ? m : best,
            undefined,
        )
    );
}

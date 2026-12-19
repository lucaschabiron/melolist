// Pure, shared by the interactive board and the server-rendered public order.
// All IDs belong to MeloList, not to an edition or an import provider.
export type Kind = "albums" | "tracks";
export type Entry = {
    id: string;
    title: string;
    artist: string;
    album: string;
    cover: string | null;
    year: number | null;
    rating: number | null; // Stored in tenths, 0 is an explicit rating.
};
export type Event =
    | { action: "win" | "skip" | "tie"; itemId: string; otherId: string }
    | { action: "move"; itemId: string; position: number }
    | { action: "release"; itemId: string };
export type Command =
    | Event
    | { action: "undo" }
    | { action: "share"; limit: number };
export type Board = {
    kind: Kind;
    entries: Entry[];
    history: Event[];
    revision: number;
    shareLimit: number;
    pending: number;
};
export type SharedEntry = Omit<Entry, "rating">;
export const limits = [10, 50, 100, 500] as const;
export type Row = Entry & {
    rank: number;
    manual: boolean;
    plays: number;
    score: number;
};
export const sessionSize = 10;

export function rank(entries: Entry[], history: Event[]) {
    const byId = new Map(entries.map((e, i) => [e.id, i]));
    const prior = entries.map((e) => ((e.rating ?? 60) - 60) * 0.045);
    const score = prior.slice(),
        plays = entries.map(() => 0);
    const fixed = new Map<number, number>();
    const edges: { a: number; b: number; y: number }[] = [];
    for (const event of history) {
        const a = byId.get(event.itemId);
        if (a === undefined) continue;
        if (event.action === "move" || event.action === "release") {
            fixed.delete(a);
            if (event.action === "move") fixed.set(a, event.position);
            continue;
        }
        const b = byId.get(event.otherId);
        if (event.action === "skip" || b === undefined || a === b) continue;
        edges.push({ a, b, y: event.action === "tie" ? 0.5 : 1 });
        plays[a] = plays[a]! + 1;
        plays[b] = plays[b]! + 1;
    }
    // Bradley–Terry with a Gaussian prior. Bound the gradient step by
    // weighted degree so a frequently compared item cannot oscillate.
    const strength = 0.55;
    const gradient = new Float64Array(entries.length);
    for (let round = 0; edges.length && round < 48; round++) {
        gradient.fill(0);
        for (const { a, b, y } of edges) {
            const d = y - 1 / (1 + Math.exp(score[b]! - score[a]!));
            gradient[a] = gradient[a]! + d;
            gradient[b] = gradient[b]! - d;
        }
        let max = 0;
        for (let i = 0; i < score.length; i++) {
            if (!plays[i]) continue;
            const change =
                (gradient[i]! + strength * (prior[i]! - score[i]!)) /
                (strength + 0.5 * plays[i]!);
            score[i] = score[i]! + change;
            max = Math.max(max, Math.abs(change));
        }
        if (max < 1e-7) break;
    }
    const order = entries
        .map((_, i) => i)
        .filter((i) => !fixed.has(i))
        .sort(
            (a, b) =>
                score[b]! - score[a]! ||
                (entries[a]!.id < entries[b]!.id ? -1 : 1),
        );
    // Reserve requested slots first. A newer placement takes precedence
    // if two items would occupy the same position.
    const slots = new Map<number, number>();
    for (const [id, position] of Array.from(fixed).reverse()) {
        let slot = Math.min(position, entries.length);
        while (slots.has(slot) && slot < entries.length) slot++;
        while (slots.has(slot)) slot--;
        slots.set(slot, id);
    }
    let next = 0;
    return entries.map((_, i): Row => {
        const index = slots.get(i + 1) ?? order[next++]!;
        return {
            ...entries[index]!,
            rank: i + 1,
            manual: fixed.has(index),
            plays: plays[index]!,
            score: score[index]!,
        };
    });
}

const key = (a: string, b: string) => (a < b ? a + ":" + b : b + ":" + a);
const pattern = [
    "near",
    "explore",
    "near",
    "near",
    "wide",
    "near",
    "explore",
    "near",
    "wide",
    "near",
    "near",
    "explore",
    "near",
    "near",
    "wide",
    "near",
    "explore",
    "near",
    "near",
    "explore",
];

// Scan a small neighbourhood of each item rather than all N(N-1)/2 pairs.
// Replay deterministically after a reload or an undo.
export function nextPair(
    rows: Row[],
    history: Event[],
    cutoff: number,
): [Row, Row] | null {
    const pool = rows.filter((r) => !r.manual);
    const n = pool.length;
    if (n < 2) return null;
    const duels = history.filter((e) => "otherId" in e);
    const step = duels.length,
        mode = pattern[step % pattern.length];
    const recent = new Map<string, number>();
    duels
        .slice(-12)
        .forEach((e, i) => recent.set(key(e.itemId, e.otherId), i + 1));
    const last = duels.at(-1);
    let best = -Infinity,
        pair: [Row, Row] | null = null;
    for (let i = 0; i < n - 1; i++) {
        const a = pool[i]!;
        for (let j = i + 1; j < Math.min(n, i + 8); j++) {
            const offset = mode === "wide" ? Math.floor((n - i - 1) * 0.35) : 0;
            const b = pool[Math.min(n - 1, j + offset)]!;
            const used = recent.get(key(a.id, b.id));
            const repeats =
                last &&
                [a, b].some(
                    (r) => last.itemId === r.id || last.otherId === r.id,
                );
            const uncertainty = 1 / (1 + a.plays) + 1 / (1 + b.plays);
            const near = 1 / (1 + Math.abs(a.score - b.score));
            const focus =
                1 / Math.sqrt(a.rank) +
                (cutoff > 0 && cutoff < n
                    ? 0.75 / (1 + Math.abs(a.rank - cutoff) / 5)
                    : 0);
            const value =
                uncertainty * (mode === "explore" ? 3 : 1) +
                (mode === "wide" ? 0 : near) +
                focus * (mode === "explore" ? 0.08 : 1) -
                (used ? 30 + used * 5 : 0) -
                (repeats && n >= 4 ? 10 : 0);
            if (value > best) {
                best = value;
                pair = (step + i) % 2 ? [b, a] : [a, b];
            }
        }
    }
    return pair;
}

// Ratings are stored in tenths. Prefer two albums from the batch, then
// one, then the rest of the library, within half a point.
export function closePair(rows: Row[], batch: string[]): [Row, Row] | null {
    const imported = new Set(batch);
    const rated = rows
        .filter((r) => !r.manual && r.rating !== null)
        .sort(
            (a, b) =>
                b.rating! - a.rating! ||
                Number(imported.has(b.id)) - Number(imported.has(a.id)),
        );
    // A close imported album can have another release between it and its
    // batch mate when sorted by score.
    for (const pool of [rated.filter((r) => imported.has(r.id)), rated]) {
        let best: [Row, Row] | null = null;
        let gap = 6;
        let preferred = false;
        for (let i = 1; i < pool.length; i++) {
            const a = pool[i - 1]!,
                b = pool[i]!;
            const delta = a.rating! - b.rating!;
            const fromBatch = imported.has(a.id) || imported.has(b.id);
            if (
                delta > 5 ||
                (preferred && !fromBatch) ||
                (preferred === fromBatch && delta >= gap)
            )
                continue;
            best = [a, b];
            gap = delta;
            preferred = fromBatch;
        }
        if (best) return best;
    }
    return null;
}

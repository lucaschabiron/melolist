// Pure, shared by the interactive board and the server-rendered public order.
// All IDs belong to MeloList, not to an edition or an import provider.
export type Kind = "albums" | "tracks";
export type Entry = {
    id: string;
    title: string;
    artist: string;
    album: string;
    trackId?: string; // Edition context for previews. Votes still use id.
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
const coverageTarget = 3;

// Weighted draw through the ranked list. Advancing by the golden ratio
// spreads consecutive draws across the list and replays exactly on Undo.
function pickFocus(pool: Row[], step: number) {
    let fewest = coverageTarget;
    for (const row of pool) fewest = Math.min(fewest, row.plays);
    // At equal exposure the rank multiplier falls from 9 at #1 to 3 at
    // #21, approaching 1 for the tail. No display limit enters the draw.
    const weights = pool.map((row) => {
        if (fewest < coverageTarget && row.plays !== fewest) return 0;
        const top = 1 + 8 / (1 + (row.rank - 1) / 20) ** 2;
        return top / (1 + row.plays);
    });
    const fraction = (step * ((Math.sqrt(5) - 1) / 2)) % 1;
    let draw = fraction * weights.reduce((sum, w) => sum + w, 0);
    for (let i = 0; i < pool.length; i++) {
        draw -= weights[i]!;
        if (draw < 0) return pool[i]!;
    }
    return pool[0]!;
}

export function nextPair(rows: Row[], history: Event[]): [Row, Row] | null {
    const pool = rows.filter((r) => !r.manual);
    const n = pool.length;
    if (n < 2) return null;
    const duels = history.filter((e) => "otherId" in e);
    // Keep at least one pair available even when the board is tiny.
    const pairWindow = Math.min(12, (n * (n - 1)) / 2 - 1);
    const recent = new Set(
        duels
            .slice(Math.max(0, duels.length - pairWindow))
            .map((e) => key(e.itemId, e.otherId)),
    );
    const coolingDown = new Set<string>();
    const cooldown = Math.min(5, Math.floor(n / 4));
    for (const e of duels.slice(Math.max(0, duels.length - cooldown))) {
        coolingDown.add(e.itemId);
        coolingDown.add(e.otherId);
    }
    function preferFresh(choices: Row[]) {
        const fresh = choices.filter((r) => !coolingDown.has(r.id));
        return fresh.length ? fresh : choices;
    }
    const available = (a: Row, b: Row) =>
        a !== b && !recent.has(key(a.id, b.id));
    // At most 12 pairs are blocked, so larger boards always have a partner.
    const anchors =
        n > recent.size + 1
            ? pool
            : pool.filter((a) => pool.some((b) => available(a, b)));
    const a = pickFocus(preferFresh(anchors), duels.length);
    const opponents = preferFresh(pool.filter((b) => available(a, b)));
    const meetings = new Map<string, number>();
    for (const e of duels) {
        if (e.itemId !== a.id && e.otherId !== a.id) continue;
        const id = e.itemId === a.id ? e.otherId : e.itemId;
        meetings.set(id, (meetings.get(id) ?? 0) + 1);
    }
    // Prefer a nearby, less compared opponent. Gradually widen the search
    // when the same neighbours have already faced each other.
    let best = Infinity;
    let b = opponents[0]!;
    for (const row of opponents) {
        const cost =
            Math.min(coverageTarget, row.plays) +
            Math.abs(row.score - a.score) +
            Math.abs(row.rank - a.rank) / 20 +
            (meetings.get(row.id) ?? 0) * 0.5;
        if (cost < best) {
            best = cost;
            b = row;
        }
    }
    return duels.length % 2 ? [b, a] : [a, b];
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

export type Candidate = {
    mbid: string;
    label: string;
    k: string;
    weight: number;
    source: "artist" | "alias" | "album";
};

export function escapePattern(s: string) {
    return s.replace(/[\\_%]/g, "\\$&");
}

// Optimal string alignment distance. Count swapped adjacent letters as
// one edit. Only run this on candidates shortlisted by an index.
export function edits(left: string, right: string, limit: number) {
    const a = Array.from(left),
        b = Array.from(right);
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
    let earlier = previous;
    for (let i = 1; i <= a.length; i++) {
        const row = [i];
        let best = i;
        for (let j = 1; j <= b.length; j++) {
            let d = Math.min(
                previous[j]! + 1,
                row[j - 1]! + 1,
                previous[j - 1]! + Number(a[i - 1] !== b[j - 1]),
            );
            if (
                i > 1 &&
                j > 1 &&
                a[i - 1] === b[j - 2] &&
                a[i - 2] === b[j - 1]
            ) {
                d = Math.min(d, earlier[j - 2]! + 1);
            }
            row.push(d);
            best = Math.min(best, d);
        }
        if (best > limit) return limit + 1;
        earlier = previous;
        previous = row;
    }
    return previous[b.length]!;
}

export function scoreMatch(c: Candidate, term: string) {
    if (!term) return 0;
    const k = c.k;
    const popularity = Math.min(26, 2.2 * Math.log2(1 + c.weight));
    const boost = popularity - (c.source === "alias" ? 6 : 0);
    if (k === term) return 100 + boost;
    if (k === "the" + term && /^the\s/i.test(c.label)) return 98 + boost;
    if (
        k.startsWith(term) ||
        (/^the\s/i.test(c.label) && k.startsWith("the" + term))
    )
        return 70 + boost;
    if (term.length < 4) return 0;
    const limit = term.length >= 8 ? 2 : 1;
    const distance = edits(term, k, limit);
    if (distance <= limit) return 68 - distance * 6 + boost;
    if (k.includes(term)) return 47 + boost;
    if (term.length >= 6 && edits(term, k.slice(0, term.length), 1) === 1)
        return 40 + boost;
    return 0;
}

export type Match = Candidate & { score: number };
export function ranked(rows: Candidate[], term: string) {
    const unique = new Map<string, Match>();
    for (const row of rows) {
        const score = scoreMatch(row, term);
        if (score > 0 && score > (unique.get(row.mbid)?.score ?? 0))
            unique.set(row.mbid, { ...row, score });
    }
    return [...unique.values()].sort(
        (a, b) =>
            b.score - a.score ||
            b.weight - a.weight ||
            a.label.length - b.label.length ||
            a.mbid.localeCompare(b.mbid),
    );
}

// Short transpositions often share too few trigrams to be shortlisted.
export function swaps(term: string) {
    const chars = Array.from(term);
    if (chars.length < 4 || chars.length > 12) return [];
    const result: string[] = [];
    for (let i = 1; i < chars.length; i++) {
        if (chars[i - 1] === chars[i]) continue;
        const copy = chars.slice();
        copy.splice(i - 1, 2, chars[i]!, chars[i - 1]!);
        result.push(copy.join(""));
    }
    return result;
}

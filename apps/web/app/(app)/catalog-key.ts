// Materialized results carry a MeloList ID. Unopened results from the
// compact index can still be resolved through their original source URL.
export function catalogKey(row: {
    id?: string | null;
    musicbrainzId: string | null;
}) {
    const key = row.id ?? row.musicbrainzId;
    if (!key) throw new Error("Missing catalog identity");
    return key;
}

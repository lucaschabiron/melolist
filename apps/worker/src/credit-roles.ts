import { getQueueRedis } from "@melolist/queue";
import { db, sql } from "@melolist/db";

type Credit = {
    group_mbid: string;
    artists: string[];
    presenter: string | null;
};
type Binding = {
    group: { value: string };
    album?: { value: string };
    role?: { value: string };
    artist?: { value: string };
    mbid?: { value: string };
};

const entity = /^https?:\/\/www\.wikidata\.org\/entity\/Q[1-9]\d*$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

// A missing performer statement is not evidence against a collaboration.
// Require an explicit producer, a different credited performer, and
// unambiguous performer identities. A performing producer stays on the album.
// Ambiguous statements affect only their group. Transport and incomplete
// batch failures must leave the entire previous result untouched.
function producerOnly(credit: Credit, rows: Binding[]) {
    if (!rows.length) throw new Error("Incomplete Wikidata credit batch");
    const albums = new Set<string>();
    const performers = new Set<string>();
    const producers = new Set<string>();
    const ids = new Map<string, Set<string>>();
    for (const row of rows) {
        if (!row.album && !row.artist && !row.role && !row.mbid) continue;
        if (!row.album || !entity.test(row.album.value)) return [];
        albums.add(row.album.value);
        if (!row.role && !row.artist && !row.mbid) continue;
        const person = row.artist?.value;
        const role = row.role?.value;
        if (
            !person ||
            !entity.test(person) ||
            !role ||
            !/^https?:\/\/www\.wikidata\.org\/prop\/direct\/P(162|175)$/.test(
                role,
            )
        )
            return [];
        (role.endsWith("P175") ? performers : producers).add(person);
        if (row.mbid) {
            if (!uuid.test(row.mbid.value)) return [];
            const matches = ids.get(person) ?? new Set<string>();
            matches.add(row.mbid.value.toLowerCase());
            ids.set(person, matches);
        }
    }
    if (albums.size !== 1 || !performers.size) return [];
    const performing = new Set<string>();
    for (const person of performers) {
        const matches = ids.get(person);
        if (matches?.size !== 1) return [];
        for (const id of matches) performing.add(id);
    }
    if (
        !credit.artists.some(
            (id) => id !== credit.presenter && performing.has(id),
        )
    )
        return [];
    const secondary = new Set<string>();
    for (const person of producers) {
        const matches = ids.get(person);
        if (matches?.size !== 1) continue;
        for (const id of matches)
            if (credit.artists.includes(id) && !performing.has(id))
                secondary.add(id);
    }
    return [...secondary];
}

// Only public release-group IDs from the catalog leave the worker. OPTIONAL
// keeps a row for every input, distinguishing an unknown album from a cut-off batch.
export async function refreshAlbumCredits(
    request: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
    const { rows } = await db.execute<Credit>(sql`
        SELECT group_mbid,artists,presenter FROM catalog_album_credit
        WHERE checked_at IS NULL OR checked_at < now() - interval '90 days'
        ORDER BY checked_at NULLS FIRST,priority DESC NULLS LAST,group_mbid LIMIT 40`);
    if (!rows.length) return;
    const query = `SELECT ?group ?album ?role ?artist ?mbid WHERE {
        VALUES ?group { ${rows.map((r) => '"' + r.group_mbid + '"').join(" ")} }
        OPTIONAL {
            ?album wdt:P436 ?group .
            OPTIONAL {
                VALUES ?role { wdt:P175 wdt:P162 }
                ?album ?role ?artist .
                OPTIONAL { ?artist wdt:P434 ?mbid }
            }
        }
    }`;
    const res = await request(
        "https://query.wikidata.org/sparql?format=json&query=" +
            encodeURIComponent(query),
        {
            headers: { "user-agent": "MeloList/1.0 (https://melolist.com)" },
            signal: AbortSignal.timeout(20000),
        },
    );
    if (!res.ok) throw new Error("Wikidata credits " + res.status);
    const { results } = (await res.json()) as {
        results: { bindings: Binding[] };
    };
    const changes = rows.map((credit) => ({
        ...credit,
        producer_only: producerOnly(
            credit,
            results.bindings.filter((r) => r.group.value === credit.group_mbid),
        ),
    }));
    // A concurrent MusicBrainz refresh can change the participants in flight.
    await db.execute(sql`
        UPDATE catalog_album_credit c SET producer_only=s.producer_only,checked_at=now()
        FROM jsonb_to_recordset(${JSON.stringify(changes)}::jsonb)
            s(group_mbid uuid,artists uuid[],presenter uuid,producer_only uuid[])
        WHERE c.group_mbid=s.group_mbid AND c.artists=s.artists
            AND c.presenter IS NOT DISTINCT FROM s.presenter`);
}

export function startCreditRefresh(byteLimit: number) {
    const redis = getQueueRedis();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function run() {
        try {
            if (
                !(await redis.set(
                    "catalog:credit-roles:lease",
                    "1",
                    "EX",
                    280,
                    "NX",
                ))
            )
                return;
            const { rows } = await db.execute(sql`
                SELECT to_regclass('catalog_album_credit') IS NOT NULL
                    AND pg_database_size(current_database()) < ${byteLimit} AS ready`);
            if (rows[0]?.ready) await refreshAlbumCredits();
        } catch {
            console.warn("[catalog] album credit refresh deferred");
        } finally {
            if (!stopped) timer = setTimeout(run, 300000);
        }
    }
    void run();
    return () => {
        stopped = true;
        clearTimeout(timer);
    };
}

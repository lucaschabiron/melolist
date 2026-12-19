import { enqueueImage } from "@melolist/queue";
import {
    db,
    eq,
    sql,
    and,
    albumImport,
    type ImportedAlbum,
} from "@melolist/db";
import { cacheSnapshotAlbums, hasCatalog } from "../catalog/hybrid";
import {
    decision,
    skipCounts,
    type Selection,
    type Match,
    type PreviewRow,
} from "./decisions";

export const owned = (userId: string, id: string) =>
    and(
        eq(albumImport.userId, userId),
        eq(albumImport.id, id),
        sql`expires_at>now()`,
    );
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Match the whole credit and title. Bound ambiguous results, including common
// titles in the hybrid snapshot, and never choose by popularity.
export async function candidates(
    rows: ImportedAlbum[],
    choices: Record<string, string | null> = {},
) {
    const snapshot = await hasCatalog();
    const { rows: hits } = await db.execute<{
        idx: number;
        ref: string;
        cached: boolean;
        title: string;
        artist: string;
        year: number | null;
        kind: string;
    }>(sql`
 WITH inputs AS MATERIALIZED (
 SELECT (ordinality-1)::int idx, lower(immutable_unaccent(r->>'artist')) artist,
 immutable_unaccent(lower(r->>'title')) title,(r->>'year')::int yr
 FROM jsonb_array_elements(${JSON.stringify(rows)}::jsonb) WITH ORDINALITY AS item(r,ordinality))
 SELECT i.idx,g.id ref,true cached,g.title,g.primary_artist_credit artist,
 extract(year from g.first_release_date)::int AS year,g.release_type::text kind FROM inputs i JOIN release_group g
 ON g.removed_at IS NULL AND g.merged_into_id IS NULL
 AND lower(immutable_unaccent(g.title))=lower(i.title)
 AND lower(immutable_unaccent(g.primary_artist_credit))=i.artist
 AND (i.yr IS NULL OR g.first_release_date IS NULL OR extract(year from g.first_release_date)=i.yr)
 ${
     snapshot
         ? sql`UNION ALL
 SELECT i.idx,hits.* FROM inputs i CROSS JOIN LATERAL (
 SELECT s.mbid,false,s.title,coalesce(s.credit,a.name),extract(year from s.issued)::int,s.kind::text FROM mb_catalog.album s JOIN mb_catalog.artist a ON s.artist_mbid=a.mbid
 WHERE left(immutable_unaccent(lower(s.title)),128) COLLATE "C"=left(i.title,128) COLLATE "C"
 AND immutable_unaccent(lower(s.title))=i.title
 AND lower(immutable_unaccent(coalesce(s.credit,a.name)))=i.artist
 AND (i.yr IS NULL OR s.issued IS NULL OR extract(year from s.issued)=i.yr)
 AND NOT EXISTS(SELECT FROM release_group g WHERE g.musicbrainz_id=s.mbid) ORDER BY s.editions DESC,s.mbid LIMIT 5) hits`
         : sql``
 }
`);
    const selected = Object.values(choices).filter((id): id is string => !!id);
    const overrides = selected.length
        ? (
              await db.execute<(typeof hits)[number]>(sql`
 SELECT g.id ref,true cached,g.title,g.primary_artist_credit artist,
 extract(year from g.first_release_date)::int AS year,g.release_type::text kind
 FROM release_group g WHERE g.id IN (${sql.join(
     selected.map((id) => sql`${id}::uuid`),
     sql`,`,
 )})
 AND g.removed_at IS NULL AND g.merged_into_id IS NULL`)
          ).rows
        : [];
    const groups = rows.map((_, idx) =>
        idx in choices
            ? overrides.filter((h) => h.ref === choices[idx])
            : hits.filter((h) => h.idx === idx),
    );
    const missing = [
        ...new Set(
            groups.flatMap((g) =>
                g.length === 1 && !g[0]!.cached ? [g[0]!.ref] : [],
            ),
        ),
    ];
    await cacheSnapshotAlbums(missing);
    return groups;
}

export async function matches(
    userId: string,
    refs: string[],
    tx: Tx | typeof db = db,
) {
    if (!refs.length) return [];
    const ids = sql.join(
        refs.map((id) => sql`${id}::uuid`),
        sql`, `,
    );
    return (
        await tx.execute<Match & { external: string | null }>(sql`
 SELECT g.id,g.musicbrainz_id AS external,g.primary_artist_credit artist,g.title,
 extract(year from g.first_release_date)::int AS year,l.rating,
 coalesce(l.heard,false) heard,coalesce(l.wanted,false) wanted,coalesce(l.archived,false) archived
 FROM release_group g LEFT JOIN user_library_item l ON l.release_group_id=g.id AND l.user_id=${userId}
 WHERE (g.id IN (${ids}) OR g.musicbrainz_id IN (${ids})) AND g.removed_at IS NULL AND g.merged_into_id IS NULL`)
    ).rows;
}

export async function preview(
    userId: string,
    id: string,
): Promise<PreviewRow[] | null> {
    const [draft] = await db
        .select()
        .from(albumImport)
        .where(owned(userId, id));
    if (!draft || draft.imported !== null) return null;
    const groups = await candidates(draft.rows, draft.choices);
    const available = await matches(
        userId,
        groups.flatMap((g) => (g.length === 1 ? [g[0]!.ref] : [])),
    );
    return draft.rows.map((album, i) => {
        const group = groups[i]!,
            hit = group[0];
        const match =
            group.length === 1
                ? available.find(
                      (m) => (hit!.cached ? m.id : m.external) === hit!.ref,
                  )
                : null;
        return {
            album,
            ambiguous: group.length > 1,
            match: match ?? null,
            revision: draft.revision,
            choice:
                draft.choices[i] === null
                    ? "skipped"
                    : draft.choices[i]
                      ? "suggested"
                      : undefined,
        };
    });
}

export async function appliedBatch(userId: string, id: string) {
    const [batch] = await db
        .select({ ids: albumImport.albumIds })
        .from(albumImport)
        .where(owned(userId, id));
    if (!batch?.ids.length) return null;
    const saved = await matches(userId, batch.ids);
    const byId = new Map(saved.map((m) => [m.id, m]));
    return batch.ids.flatMap((key) => byId.get(key) ?? []);
}

export async function applyImport(
    userId: string,
    id: string,
    picks: Selection[],
    revision = 0,
    skipped?: string[],
) {
    const ids = picks.map((p) => p.id);
    if (
        !ids.length ||
        new Set(ids).size !== ids.length ||
        new Set(picks.map((p) => p.index)).size !== ids.length
    )
        return null;
    const imported = await db.transaction(async (tx) => {
        const [draft] = await tx
            .select()
            .from(albumImport)
            .where(owned(userId, id))
            .for("update");
        if (!draft || draft.imported !== null || draft.revision !== revision)
            return null;
        const skipSummary = skipped ? skipCounts(skipped) : null;
        if (
            skipped &&
            (!skipSummary || skipped.length + picks.length !== draft.count)
        )
            return null;
        // Same locks as saveEntry, in stable order across concurrent imports.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId} || ':' || x,0))
 FROM (SELECT value AS x FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb) ORDER BY value) ordered`);
        const current = await matches(userId, ids, tx);
        const values = [];
        for (const p of picks) {
            const album = draft.rows[p.index],
                m = current.find((r) => r.id === p.id);
            if (!album || !m || m.archived || m.rating !== p.previous)
                return null;
            const action = decision(album, m);
            if (
                action === "Already saved" ||
                (action === "Replace rating" && !p.replace)
            )
                return null;
            values.push(
                sql`(${userId},${m.id}::uuid,${album.rating}::int,${album.heard},${!album.heard},${album.heard ? "listened" : "backlog"}::user_library_status)`,
            );
        }
        // Import only library fields. Historical scores do not create diary or feed entries.
        await tx.execute(sql`INSERT INTO user_library_item(user_id,release_group_id,rating,heard,wanted,status)
 VALUES ${sql.join(values, sql`, `)}
 ON CONFLICT(user_id,release_group_id) DO UPDATE SET
 rating=coalesce(excluded.rating,user_library_item.rating),heard=excluded.heard,
 wanted=excluded.wanted,status=excluded.status,updated_at=now()`);
        await tx
            .update(albumImport)
            .set({
                rows: [],
                choices: {},
                albumIds: ids,
                imported: picks.length,
                skipSummary,
            })
            .where(eq(albumImport.id, id));
        return current
            .map((m) => m.external)
            .filter((id): id is string => !!id);
    });
    if (!imported) return null;
    // Only queue after commit. The worker sweep recovers unavailable Redis.
    if (process.env.CATALOG_IMAGE_CACHE === "true" && process.env.REDIS_URL) {
        void Promise.all(
            imported.map((id) => enqueueImage("covers", id)),
        ).catch(() => console.warn("[images] import cache deferred"));
    }
    return { imported: picks.length };
}

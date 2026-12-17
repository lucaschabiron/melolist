import { and, db, eq, albumImport, importGrant, sql } from "@melolist/db";
import { z } from "zod";
import { hasCatalog, cacheSnapshotAlbums } from "../catalog/hybrid";
import { searchCatalogReleaseGroups } from "../catalog/search";
import { activeAccess, issuer } from "./oauth";
import { candidates, owned } from "./store";

const number = z.number().int().min(1).max(200);
export const reconcileInput = z.object({
    id: z.string().uuid(),
    revision: z
        .number()
        .int()
        .nonnegative()
        .optional()
        .describe("Required with changes. Use the latest returned revision."),
    changes: z
        .array(
            z.strictObject({
                row: number,
                albumId: z.union([
                    z.string().uuid(),
                    z.literal("skip"),
                    z.literal("reset"),
                ]),
            }),
        )
        .min(1)
        .max(200)
        .optional(),
    searches: z
        .array(
            z.strictObject({
                row: number,
                query: z.string().trim().min(1).max(150),
            }),
        )
        .min(1)
        .max(5)
        .optional(),
    view: z.enum(["issues", "all"]).default("issues"),
    fromRow: number.default(1),
});
type Request = z.infer<typeof reconcileInput>;

export function reviewUrl(id: string) {
    const url = new URL("/settings?tab=imports", issuer);
    url.searchParams.set("draft", id);
    return url.href;
}

// Resolve both cached IDs and snapshot references to canonical local album IDs.
// No library table participates in this operation.
async function resolveChoices(ids: string[]) {
    const refs = [...new Set(ids.map((id) => id.toLowerCase()))];
    const resolved = new Map<string, string>();
    if (!refs.length) return resolved;
    if (await hasCatalog()) await cacheSnapshotAlbums(refs);
    const list = sql.join(
        refs.map((id) => sql`${id}::uuid`),
        sql`,`,
    );
    const { rows } = await db.execute<{
        id: string;
        external: string | null;
    }>(sql`
        SELECT id,musicbrainz_id AS external FROM release_group
        WHERE (id IN (${list}) OR musicbrainz_id IN (${list}))
        AND removed_at IS NULL AND merged_into_id IS NULL`);
    for (const r of rows) if (r.external) resolved.set(r.external, r.id);
    for (const r of rows) resolved.set(r.id, r.id);
    return resolved;
}

export async function reconcile(
    userId: string,
    grantId: string,
    hash: string,
    input: Request,
) {
    const { id, changes = [], searches = [] } = input;
    const pending = and(
        owned(userId, id),
        eq(albumImport.grantId, grantId),
        sql`imported IS NULL`,
    );
    const [draft] = await db.select().from(albumImport).where(pending);
    if (!draft) return null;
    if (
        [...changes, ...searches].some((c) => c.row > draft.count) ||
        new Set(changes.map((c) => c.row)).size !== changes.length
    )
        return {
            error: "Use each source row once per change set. Row numbers start at 1.",
        };
    if (changes.length) {
        if (input.revision !== draft.revision)
            return {
                error: "Read the latest revision and matches before editing.",
            };
        const resolved = await resolveChoices(
            changes.flatMap((c) =>
                ["skip", "reset"].includes(c.albumId) ? [] : [c.albumId],
            ),
        );
        for (const { row, albumId } of changes) {
            if (albumId === "reset") delete draft.choices[row - 1];
            else if (albumId === "skip") draft.choices[row - 1] = null;
            else {
                const match = resolved.get(albumId.toLowerCase());
                if (!match)
                    return {
                        error:
                            "Unknown album at row " +
                            row +
                            ". Search again. No changes saved.",
                    };
                draft.choices[row - 1] = match;
            }
        }
        const updated = await db.transaction(async (tx) => {
            // Serialize against revocation, refresh and web confirmation.
            const [grant] = await tx
                .select({ id: importGrant.id })
                .from(importGrant)
                .where(and(eq(importGrant.id, grantId), activeAccess(hash)))
                .for("update");
            if (!grant) return false;
            const result = await tx
                .update(albumImport)
                .set({ choices: draft.choices, revision: draft.revision + 1 })
                .where(and(pending, eq(albumImport.revision, draft.revision)))
                .returning({ id: albumImport.id });
            return result.length === 1;
        });
        if (!updated)
            return {
                error: "Draft or access changed. Check its status and reload before editing.",
            };
        draft.revision++;
    }
    const groups = await candidates(draft.rows, draft.choices);
    const lines = groups.map((group, i) => {
        const hit = group.length === 1 ? group[0] : undefined;
        const duplicate =
            hit &&
            groups.some(
                (other, j) =>
                    i !== j && other.length === 1 && other[0]!.ref === hit.ref,
            );
        const reason =
            draft.choices[i] === null
                ? "skipped"
                : duplicate
                  ? "duplicate"
                  : hit
                    ? "matched"
                    : group.length
                      ? "ambiguous"
                      : "unmatched";
        const { artist, title, year } = draft.rows[i]!;
        return {
            row: i + 1,
            artist,
            title,
            year,
            reason,
            candidates: group
                .slice(0, 5)
                .map(({ ref, artist, title, year, kind }) => ({
                    albumId: ref,
                    artist,
                    title,
                    year,
                    kind,
                })),
        };
    });
    const issues = lines.filter(
        (x) => x.reason !== "matched" && x.reason !== "skipped",
    );
    const page = (input.view === "issues" ? issues : lines).filter(
        (x) => x.row >= input.fromRow,
    );
    const results = [];
    for (const { row, query } of searches) {
        const { releaseGroups } = await searchCatalogReleaseGroups(query);
        results.push({
            row,
            albums: releaseGroups
                .slice(0, 6)
                .map((r) => ({
                    albumId: r.mbid,
                    artist: r.artistCredit,
                    title: r.title,
                    year: r.firstReleaseDate?.slice(0, 4),
                    kind: r.releaseType,
                })),
        });
    }
    const skipped = lines.filter((x) => x.reason === "skipped").length;
    return {
        id,
        status: "awaiting_review",
        reviewUrl: reviewUrl(id),
        revision: draft.revision,
        count: lines.length,
        matched: lines.length - issues.length - skipped,
        skipped,
        needsReview: issues.length,
        rows: page.slice(0, 12),
        nextFromRow: page[12]?.row ?? null,
        searchResults: results,
        next: issues.length
            ? "Resolve uncertain rows or leave them for review in MeloList."
            : "Send the review URL. Only the user can confirm in MeloList.",
    };
}

import {
    db,
    sql,
    eq,
    musicbrainzFetchLog,
    release,
    releaseMedium,
    releaseGroup,
} from "@melolist/db";
import { releasePages } from "@melolist/musicbrainz";
import type { Job } from "bullmq";
import type { MusicbrainzJobData } from "@melolist/queue";
import { mapReleaseStatus, parseDate } from "../mappers";
import {
    cachedTracklists,
    savePreview,
    insertTracks,
    hasTracks,
} from "../tracklists";

export async function processFetchReleases(
    job: Job<MusicbrainzJobData["fetch-releases"]>,
): Promise<{ count: number }> {
    const { releaseGroupMbid } = job.data;
    let releaseGroupId: string | null = null;

    try {
        const [rgRow] = await db
            .select({ id: releaseGroup.id })
            .from(releaseGroup)
            .where(eq(releaseGroup.musicbrainzId, releaseGroupMbid))
            .limit(1);

        if (!rgRow) {
            throw new Error(
                `release-group ${releaseGroupMbid} not seeded — cannot attach releases`,
            );
        }

        releaseGroupId = rgRow.id;

        await db
            .update(releaseGroup)
            .set({ releasesStatus: "seeding" })
            .where(eq(releaseGroup.id, rgRow.id));

        if (!job.attemptsMade) {
            const {
                rows: [row],
            } = await db.execute(
                sql`SELECT ${hasTracks} AS loaded FROM release_group g WHERE g.id=${releaseGroupId}`,
            );
            if (!row?.loaded) {
                try {
                    const preview = (
                        await cachedTracklists([releaseGroupMbid])
                    ).get(releaseGroupMbid);
                    if (preview) await savePreview(releaseGroupMbid, preview);
                } catch {
                    console.warn(
                        "[tracklists] preview unavailable, fetching editions",
                    );
                }
            }
        }
        let count = 0;
        for await (const releases of releasePages(releaseGroupMbid)) {
            await db.transaction(async (tx) => {
                for (const r of releases) {
                    const values = {
                        musicbrainzId: r.id,
                        releaseGroupId: rgRow.id,
                        title: r.title,
                        status: mapReleaseStatus(r.status),
                        releaseDate: parseDate(r.date),
                        country: r.country ?? null,
                        lastFetchedAt: new Date(),
                    };

                    const [releaseRow] = await tx
                        .insert(release)
                        .values(values)
                        .onConflictDoUpdate({
                            target: release.musicbrainzId,
                            set: values,
                        })
                        .returning({ id: release.id });

                    if (
                        !r.media?.some((m) => m.tracks?.length) ||
                        r.media.some(
                            (m) =>
                                (m["track-count"] ?? 0) >
                                (m.tracks?.length ?? 0),
                        )
                    )
                        continue;
                    await tx
                        .delete(releaseMedium)
                        .where(eq(releaseMedium.releaseId, releaseRow!.id));

                    await insertTracks(tx, releaseRow!.id, r);
                }
            });
            count += releases.length;
        }
        await db
            .update(releaseGroup)
            .set({ releasesStatus: "ready", releasesFetchedAt: new Date() })
            .where(eq(releaseGroup.id, rgRow.id));

        await db.insert(musicbrainzFetchLog).values({
            entityType: "release_group",
            operation: "fetch_releases",
            musicbrainzId: releaseGroupMbid,
            status: "success",
        });

        return { count };
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);

        // While BullMQ is backing off, polling clients must not schedule a
        // second job for the same album.
        if (
            releaseGroupId &&
            job.attemptsMade + 1 >= (job.opts.attempts ?? 1)
        ) {
            await db
                .update(releaseGroup)
                .set({ releasesStatus: "failed" })
                .where(eq(releaseGroup.id, releaseGroupId));
        }

        await db.insert(musicbrainzFetchLog).values({
            entityType: "release_group",
            operation: "fetch_releases",
            musicbrainzId: releaseGroupMbid,
            status: "failure",
            error: message,
        });
        throw err;
    }
}

import {
    db,
    sql,
    eq,
    musicbrainzFetchLog,
    release,
    releaseMedium,
    releaseGroup,
    releaseTrack,
} from "@melolist/db";
import { releasePages } from "@melolist/musicbrainz";
import type { Job } from "bullmq";
import type { MusicbrainzJobData } from "@melolist/queue";
import { mapReleaseStatus, parseDate } from "../mappers";

function mbidOrNull(value: string | null | undefined): string | null {
    return value ?? null;
}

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

                    for (const medium of r.media ?? []) {
                        const [mediumRow] = await tx
                            .insert(releaseMedium)
                            .values({
                                releaseId: releaseRow!.id,
                                position: medium.position,
                                format: medium.format ?? null,
                                title: medium.title ?? null,
                                trackCount: medium["track-count"] ?? null,
                            })
                            .returning({ id: releaseMedium.id });

                        if (medium.tracks?.length) {
                            await tx.insert(releaseTrack).values(
                                medium.tracks.map((track) => ({
                                    mediumId: mediumRow!.id,
                                    // Ingestion trigger resolves or creates a permanent recording.
                                    recordingId: sql`default`,
                                    musicbrainzId: mbidOrNull(track.id),
                                    recordingMbid: mbidOrNull(
                                        track.recording?.id,
                                    ),
                                    position: track.position,
                                    number: track.number ?? null,
                                    title: track.title,
                                    lengthMs:
                                        track.length ??
                                        track.recording?.length ??
                                        null,
                                })),
                            );
                        }
                    }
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

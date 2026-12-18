import { chartAlbum } from "./songs";
import { resolveRecording, localArtist } from "./identity";
import { discography } from "./discography";
import {
    localOnly,
    resolveAlbum,
    snapshotArtist,
    snapshotDiscography,
} from "./hybrid";
import { Elysia, t } from "elysia";
import {
    db,
    artist,
    releaseGroup,
    release,
    releaseMedium,
    releaseTrack,
    eq,
    and,
    asc,
    inArray,
    sql,
} from "@melolist/db";
import {
    enqueueImage,
    queuePortrait,
    enqueueFetchArtist,
    enqueueFetchReleaseGroup,
    enqueueFetchReleases,
    enqueueRefreshArtist,
    getJobStatus,
} from "@melolist/queue";
import { authPlugin } from "../../lib/auth-plugin";
import { searchCatalog, searchCatalogReleaseGroups } from "./search";

const UUID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ARTIST_DISCOGRAPHY_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function requestArtwork(
    kind: "covers" | "artists",
    mbid: string,
    url: unknown,
) {
    if (process.env.CATALOG_IMAGE_CACHE !== "true" || typeof url !== "string")
        return;
    if (
        !/^https:\/\/(coverartarchive\.org|commons\.wikimedia\.org|thumb\.wikimedia\.org|upload\.wikimedia\.org)\//.test(
            url,
        )
    )
        return;
    void enqueueImage(kind, mbid, url).catch(() =>
        console.warn("[images] queue unavailable"),
    );
}

// Refresh old profiles lazily. Reading an artist never waits for Wikimedia.
function refreshProfile(
    mbid: string,
    row: { profile?: unknown; lastFetchedAt?: unknown; imageUrl?: unknown },
) {
    const age = row.lastFetchedAt
        ? Date.now() - new Date(String(row.lastFetchedAt)).getTime()
        : Infinity;
    const partial =
        typeof row.profile === "object" &&
        row.profile &&
        "partial" in row.profile &&
        row.profile.partial;
    const ttl = partial ? 3600000 : (row.imageUrl ? 30 : 1) * 86400000;
    if (!row.profile || age > ttl) {
        void enqueueRefreshArtist(mbid).catch(() =>
            console.warn("[artists] profile queue unavailable"),
        );
    }
}

function pollUrl(jobId: string): string {
    return `/catalog/jobs/${jobId}`;
}

type ReleaseRow = Pick<
    typeof release.$inferSelect,
    "id" | "status" | "releaseDate" | "title" | "musicbrainzId"
>;

function isOlderThan(date: Date | null, ttlMs: number) {
    if (!date) return true;
    return Date.now() - date.getTime() > ttlMs;
}

function sortReleaseCandidates(a: ReleaseRow, b: ReleaseRow) {
    const officialDelta =
        Number(b.status === "official") - Number(a.status === "official");
    if (officialDelta !== 0) return officialDelta;

    const aDate = a.releaseDate ?? "9999-99-99";
    const bDate = b.releaseDate ?? "9999-99-99";
    const dateDelta = aDate.localeCompare(bDate);
    if (dateDelta !== 0) return dateDelta;

    return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
}

// A release group can have hundreds of editions. Fetch summary metadata
// together and load the tracks only for the chosen edition.
async function releaseEditions(releaseGroupId: string) {
    const rows = await db
        .select({
            id: release.id,
            musicbrainzId: release.musicbrainzId,
            title: release.title,
            status: release.status,
            country: release.country,
            releaseDate: release.releaseDate,
            formats: sql<
                string[]
            >`array(select distinct format from release_medium where release_id="release"."id" and format is not null order by format)`,
            trackCount: sql<number>`(select count(*)::int from release_medium m join release_track t on t.medium_id=m.id where m.release_id="release"."id")`,
        })
        .from(release)
        .where(
            and(
                eq(release.releaseGroupId, releaseGroupId),
                sql`${release.removedAt} IS NULL AND ${release.mergedIntoId} IS NULL`,
            ),
        );
    return rows.sort(sortReleaseCandidates);
}

async function releaseTracklist(selected: ReleaseRow) {
    const mediaRows = await db
        .select()
        .from(releaseMedium)
        .where(eq(releaseMedium.releaseId, selected.id))
        .orderBy(asc(releaseMedium.position));

    if (mediaRows.length === 0) {
        return {
            release: selected,
            media: [],
        };
    }

    const tracks = await db
        .select()
        .from(releaseTrack)
        .where(
            inArray(
                releaseTrack.mediumId,
                mediaRows.map((m) => m.id),
            ),
        )
        .orderBy(asc(releaseTrack.position));

    const tracksByMedium = new Map<string, typeof tracks>();
    for (const track of tracks) {
        const list = tracksByMedium.get(track.mediumId) ?? [];
        list.push(track);
        tracksByMedium.set(track.mediumId, list);
    }

    return {
        release: selected,
        media: mediaRows.map((medium) => ({
            ...medium,
            tracks: tracksByMedium.get(medium.id) ?? [],
        })),
    };
}

function serializeReleaseGroup(row: {
    id: string;
    musicbrainzId: string | null;
    title: string;
    primaryArtistCredit: string;
    firstReleaseDate: string | null;
    coverArtUrl: string | null;
    artistMbid?: string | null;
}) {
    return {
        id: row.id,
        mbid: row.id,
        title: row.title,
        primaryArtistCredit: row.primaryArtistCredit,
        artistMbid: row.artistMbid ?? null,
        year: row.firstReleaseDate
            ? Number(row.firstReleaseDate.slice(0, 4))
            : null,
        coverArtUrl: row.coverArtUrl,
    };
}

export const catalogController = new Elysia({
    name: "catalog",
    prefix: "/catalog",
})
    .use(authPlugin)

    .get(
        "/artists/:mbid",
        async ({ params: { mbid }, status }) => {
            if (!UUID_RE.test(mbid))
                return status(400, { error: "invalid mbid" });

            const local = await localArtist(mbid);
            if (!local && localOnly())
                return status(404, { error: "artist not found" });
            const sourceId = local ? local.musicbrainzId : mbid;
            const imported = sourceId ? await snapshotArtist(sourceId) : null;
            const row = local ?? imported;
            if (row) {
                if (sourceId && !localOnly()) {
                    if (row.profileSeedStatus !== "ready")
                        void enqueueFetchArtist(sourceId).catch(() =>
                            console.warn("[artists] profile queue unavailable"),
                        );
                    else refreshProfile(sourceId, row);
                    requestArtwork("artists", sourceId, row.imageUrl);
                }
                return { artist: row };
            }
            const job = await enqueueFetchArtist(mbid);
            return status(202, {
                jobId: job.id!,
                pollUrl: pollUrl(job.id!),
            });
        },
        {
            auth: true,
            params: t.Object({ mbid: t.String() }),
        },
    )

    .get(
        "/artists/:mbid/release-groups",
        async ({ params: { mbid }, query, status, user }) => {
            if (!UUID_RE.test(mbid))
                return status(400, { error: "invalid mbid" });

            const local = await localArtist(mbid);
            if (!local && localOnly())
                return status(404, { error: "artist not found" });
            const sourceId = local ? local.musicbrainzId : mbid;
            const imported = sourceId ? await snapshotArtist(sourceId) : null;
            if (imported && sourceId) {
                return {
                    artist: local ?? imported,
                    releaseGroups: await snapshotDiscography(
                        sourceId,
                        query,
                        user.id,
                    ),
                    discographyStatus: "ready",
                };
            }
            const artistRow = local;
            if (!artistRow) {
                const job = await enqueueFetchArtist(mbid);
                return status(202, {
                    jobId: job.id!,
                    pollUrl: pollUrl(job.id!),
                });
            }
            const discographyIsStale =
                !localOnly() &&
                !!sourceId &&
                isOlderThan(
                    artistRow.discographyFetchedAt,
                    ARTIST_DISCOGRAPHY_TTL_MS,
                );
            if (discographyIsStale && sourceId)
                void enqueueRefreshArtist(sourceId).catch(() =>
                    console.warn("[artists] queue unavailable"),
                );

            const filters = [eq(releaseGroup.artistId, artistRow.id)];
            const canonical = query.canonical === "true";
            if (canonical) {
                filters.push(
                    inArray(releaseGroup.releaseType, ["album", "soundtrack"]),
                );
            } else if (query.type) {
                filters.push(
                    eq(
                        releaseGroup.releaseType,
                        query.type as (typeof releaseGroup.releaseType.enumValues)[number],
                    ),
                );
            }

            const rgs = await db
                .select()
                .from(releaseGroup)
                .where(and(...filters));

            return {
                artist: artistRow,
                releaseGroups: discography(rgs, canonical),
                discographyStatus: discographyIsStale ? "refreshing" : "ready",
            };
        },
        {
            auth: true,
            params: t.Object({ mbid: t.String() }),
            query: t.Object({
                canonical: t.Optional(t.String()),
                type: t.Optional(t.String()),
            }),
        },
    )

    .get(
        "/recordings/:mbid",
        async ({ params: { mbid }, status }) => {
            if (!UUID_RE.test(mbid))
                return status(400, { error: "invalid mbid" });

            const entity = await resolveRecording(mbid);
            if (!entity) return status(404, { error: "recording not found" });
            const rows = await db
                .select({
                    trackId: releaseTrack.id,
                    recordingId: releaseTrack.recordingId,
                    trackTitle: releaseTrack.title,
                    trackNumber: releaseTrack.number,
                    trackPosition: releaseTrack.position,
                    lengthMs: releaseTrack.lengthMs,
                    mediumPosition: releaseMedium.position,
                    mediumTitle: releaseMedium.title,
                    mediumFormat: releaseMedium.format,
                    release: {
                        id: release.id,
                        mbid: release.id,
                        title: release.title,
                        status: release.status,
                        releaseDate: release.releaseDate,
                        country: release.country,
                    },
                    artistMbid: artist.id,
                    releaseGroup,
                })
                .from(releaseTrack)
                .innerJoin(
                    releaseMedium,
                    eq(releaseTrack.mediumId, releaseMedium.id),
                )
                .innerJoin(release, eq(releaseMedium.releaseId, release.id))
                .innerJoin(
                    releaseGroup,
                    eq(release.releaseGroupId, releaseGroup.id),
                )
                .innerJoin(artist, eq(releaseGroup.artistId, artist.id))
                .where(
                    and(
                        eq(releaseTrack.recordingId, entity.id),
                        sql`${release.removedAt} IS NULL AND ${release.mergedIntoId} IS NULL AND ${releaseGroup.removedAt} IS NULL AND ${releaseGroup.mergedIntoId} IS NULL AND ${artist.removedAt} IS NULL AND ${artist.mergedIntoId} IS NULL`,
                    ),
                )
                .orderBy(
                    asc(release.releaseDate),
                    asc(releaseMedium.position),
                    asc(releaseTrack.position),
                );

            const first = rows[0];
            const preview = first ? undefined : await chartAlbum(entity.id);
            return {
                preview,
                recording: {
                    id: entity.id,
                    songId: entity.songId,
                    mbid,
                    title:
                        entity.title ??
                        first?.trackTitle ??
                        preview?.song ??
                        "Unknown recording",
                    primaryArtistCredit:
                        first?.releaseGroup.primaryArtistCredit ??
                        preview?.artist ??
                        "",
                    lengthMs: entity.lengthMs ?? first?.lengthMs ?? null,
                },
                appearances: rows.map((row) => ({
                    trackId: row.trackId,
                    title: row.trackTitle,
                    number: row.trackNumber,
                    position: row.trackPosition,
                    lengthMs: row.lengthMs,
                    medium: {
                        position: row.mediumPosition,
                        title: row.mediumTitle,
                        format: row.mediumFormat,
                    },
                    release: row.release,
                    releaseGroup: serializeReleaseGroup({
                        ...row.releaseGroup,
                        artistMbid: row.artistMbid,
                    }),
                })),
            };
        },
        {
            auth: true,
            params: t.Object({ mbid: t.String() }),
        },
    )

    .get(
        "/release-groups/:mbid",
        async ({ params: { mbid }, query, status }) => {
            if (!UUID_RE.test(mbid))
                return status(400, { error: "invalid mbid" });

            const rg = await resolveAlbum(mbid);

            if (rg) {
                const sourceId = localOnly() ? null : rg.musicbrainzId;
                if (sourceId)
                    requestArtwork("covers", sourceId, rg.coverArtUrl);
                const [artistRow] = await db
                    .select()
                    .from(artist)
                    .where(eq(artist.id, rg.artistId))
                    .limit(1);

                const editions = await releaseEditions(rg.id);
                const choice = query.edition
                    ? editions.find(
                          (e) =>
                              e.id === query.edition ||
                              e.musicbrainzId === query.edition,
                      )
                    : (editions.find((e) => e.trackCount > 0) ?? editions[0]);
                if (query.edition && !choice)
                    return status(404, {
                        error: "Edition not found on this album",
                    });
                const tracklist = choice
                    ? await releaseTracklist(choice)
                    : null;
                let tracksStatus = sourceId
                    ? (rg.releasesStatus ?? "pending")
                    : "ready";
                const staleEmpty =
                    tracksStatus === "ready" &&
                    !editions.some((e) => e.trackCount) &&
                    isOlderThan(rg.releasesFetchedAt, 7 * 24 * 60 * 60 * 1000);
                if (
                    sourceId &&
                    (tracksStatus === "pending" ||
                        (tracksStatus === "seeding" && !choice?.trackCount) ||
                        tracksStatus === "failed" ||
                        staleEmpty)
                ) {
                    try {
                        const job = await enqueueFetchReleases(sourceId);
                        const state = await job.getState();
                        tracksStatus =
                            state === "failed"
                                ? "failed"
                                : state === "completed"
                                  ? "ready"
                                  : "seeding";
                    } catch {
                        tracksStatus = "failed";
                    }
                }

                return {
                    releaseGroup: rg,
                    artist: artistRow ?? null,
                    tracksStatus,
                    selectedRelease: tracklist?.release ?? null,
                    media: tracklist?.media ?? [],
                    editions,
                };
            }

            if (localOnly()) return status(404, { error: "album not found" });
            const job = await enqueueFetchReleaseGroup(mbid);
            return status(202, {
                jobId: job.id!,
                pollUrl: pollUrl(job.id!),
            });
        },
        {
            auth: true,
            params: t.Object({ mbid: t.String() }),
            query: t.Object({
                edition: t.Optional(t.String({ format: "uuid" })),
            }),
        },
    )

    .get(
        "/search",
        async ({ query, status }) => {
            const q = query.q.trim();
            if (q.length < 2) return status(400, { error: "query too short" });
            const data = await searchCatalog(q);
            // At most one exact, signed-in result. Never queue arbitrary
            // prefixes or trigger downloads while a crawler explores the site.
            const top = data.artists[0];
            if (
                !localOnly() &&
                process.env.CATALOG_IMAGE_CACHE === "true" &&
                top?.mbid &&
                !top.imageUrl &&
                top.name.toLowerCase() === q.toLowerCase() &&
                top.source === "local"
            ) {
                void queuePortrait(top.mbid, true).catch(() =>
                    console.warn("[portraits] queue unavailable"),
                );
            }
            return data;
        },
        {
            auth: true,
            query: t.Object({
                q: t.String({ minLength: 2, maxLength: 128 }),
            }),
        },
    )

    .get(
        "/search/release-groups",
        async ({ query, status }) => {
            const q = query.q.trim();
            if (q.length < 2) return status(400, { error: "query too short" });
            return searchCatalogReleaseGroups(q);
        },
        {
            auth: true,
            query: t.Object({
                q: t.String({ minLength: 2, maxLength: 128 }),
            }),
        },
    )

    .get(
        "/jobs/:id",
        async ({ params: { id }, status }) => {
            const job = await getJobStatus(id);
            if (!job) return status(404, { error: "job not found" });
            return job;
        },
        {
            auth: true,
            params: t.Object({ id: t.String() }),
        },
    );

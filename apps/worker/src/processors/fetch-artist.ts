import { enqueueImage } from "@melolist/queue";
import {
    artist,
    db,
    eq,
    sql,
    musicbrainzFetchLog,
    releaseGroup,
} from "@melolist/db";
import {
    browseReleaseGroupsByArtist,
    coverArtUrl,
    getArtist,
    resolveArtistImageUrl,
} from "@melolist/musicbrainz";
import type { Job } from "bullmq";
import type { MusicbrainzJobData } from "@melolist/queue";
import {
    joinArtistCredit,
    mapReleaseType,
    parseDate,
    parseYear,
} from "../mappers";

export async function processFetchArtist(
    job: Job<MusicbrainzJobData["fetch-artist"]>,
): Promise<{ artistId: string }> {
    const { mbid } = job.data;
    let profileWritten = false;

    try {
        const mb = await getArtist(mbid);
        const imageUrl = await resolveArtistImageUrl(mb);

        const values = {
            musicbrainzId: mb.id,
            name: mb.name,
            sortName: mb["sort-name"] ?? null,
            disambiguation: mb.disambiguation ?? null,
            country: mb.country ?? null,
            imageUrl,
            foundedYear: parseYear(mb["life-span"]?.begin),
            dissolvedYear: parseYear(mb["life-span"]?.end),
            profileSeedStatus: "ready" as const,
            discographySeedStatus: "seeding" as const,
            lastFetchedAt: new Date(),
            discographyFetchedAt: null,
        };

        const [row] = await db
            .insert(artist)
            .values(values)
            .onConflictDoUpdate({
                target: artist.musicbrainzId,
                set: values,
            })
            .returning({ id: artist.id });

        const artistId = row!.id;
        profileWritten = true;
        if (imageUrl && process.env.IMAGES_R2_BUCKET) {
            void enqueueImage("artists", mb.id).catch(() =>
                console.warn("[images] portrait queue unavailable"),
            );
        }

        const catalog = await db.execute(
            sql`SELECT to_regclass('mb_catalog.artist') AS installed`,
        );
        const indexed =
            catalog.rows[0]?.installed &&
            (
                await db.execute(sql`
            SELECT 1 FROM mb_catalog.artist WHERE mbid=${mbid}`)
            ).rowCount;
        const rgs = indexed ? [] : await browseReleaseGroupsByArtist(mbid);
        for (const rg of rgs) {
            const mappedType = mapReleaseType(rg);
            const secondaryTypes = rg["secondary-types"] ?? [];
            const rgValues = {
                musicbrainzId: rg.id,
                artistId,
                primaryArtistCredit: joinArtistCredit(
                    rg["artist-credit"],
                    mb.name,
                ),
                title: rg.title,
                releaseType: mappedType,
                secondaryTypes,
                firstReleaseDate: parseDate(rg["first-release-date"]),
                lastFetchedAt: new Date(),
            };
            // Only metadata is refreshed here. Never reset edition state.
            await db
                .insert(releaseGroup)
                .values({
                    ...rgValues,
                    coverArtUrl: coverArtUrl(rg.id),
                    releasesStatus: "pending",
                })
                .onConflictDoUpdate({
                    target: releaseGroup.musicbrainzId,
                    set: rgValues,
                });
        }

        await db
            .update(artist)
            .set({
                discographySeedStatus: "ready",
                discographyFetchedAt: new Date(),
            })
            .where(eq(artist.id, artistId));

        await db.insert(musicbrainzFetchLog).values({
            entityType: "artist",
            operation: "fetch_artist",
            musicbrainzId: mbid,
            status: "success",
        });

        return { artistId };
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);

        await db
            .update(artist)
            .set(
                profileWritten
                    ? { discographySeedStatus: "failed" }
                    : {
                          profileSeedStatus: "failed",
                          discographySeedStatus: "failed",
                      },
            )
            .where(eq(artist.musicbrainzId, mbid));

        await db.insert(musicbrainzFetchLog).values({
            entityType: "artist",
            operation: "fetch_artist",
            musicbrainzId: mbid,
            status: "failure",
            error: message,
        });
        throw err;
    }
}

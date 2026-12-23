import { saveSharedCredits, upsertArtistStub } from "../album-credits";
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
    MusicbrainzError,
    type MbArtist,
    artistProfile,
} from "@melolist/musicbrainz";
import type { Job } from "bullmq";
import type { MusicbrainzJobData } from "@melolist/queue";
import {
    joinArtistCredit,
    mapReleaseType,
    parseDate,
    parseYear,
} from "../mappers";

export async function loadArtist(mbid: string) {
    let mb: MbArtist;
    try {
        mb = await getArtist(mbid);
    } catch (error) {
        if (!(error instanceof MusicbrainzError) || error.status !== 503)
            throw error;
        const { rows } = await db.execute(
            sql`SELECT to_regclass('mb_catalog.artist') AS installed`,
        );
        if (!rows[0]?.installed) throw error;
        const local = (
            await db.execute<MbArtist>(sql`
            SELECT mbid AS id, name, coalesce(sort_name,name) AS "sort-name", comment AS disambiguation, country,
                json_build_object('begin',founded::text,'end',dissolved::text) AS "life-span"
            FROM mb_catalog.artist WHERE mbid=${mbid}`)
        ).rows[0];
        if (!local) throw error;
        const details = await artistProfile(local, true);
        if (!details.imageUrl && !details.bio) throw error;
        return { mb: local, ...details };
    }
    return { mb, ...(await artistProfile(mb)) };
}

export async function processFetchArtist(
    job: Job<MusicbrainzJobData["fetch-artist"]>,
): Promise<{ artistId: string }> {
    const { mbid } = job.data;
    let profileWritten = false;

    try {
        const { mb, imageUrl, profile, bio } = await loadArtist(mbid);

        const values = {
            musicbrainzId: mb.id,
            name: mb.name,
            sortName: mb["sort-name"] ?? null,
            disambiguation: mb.disambiguation ?? null,
            country: mb.country ?? null,
            imageUrl,
            profile,
            bio,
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
                // Keep credited photos and bios through transient upstream outages.
                set: {
                    ...values,
                    imageUrl:
                        imageUrl ??
                        sql`CASE WHEN artist.profile->>'photo' IS NOT NULL THEN artist.image_url END`,
                    bio:
                        bio ??
                        sql`CASE WHEN artist.profile->>'article' IS NOT NULL THEN artist.bio END`,
                    profile: sql`excluded.profile ||
                        CASE WHEN ${profile.partial}::boolean AND artist.profile IS NOT NULL THEN
                            jsonb_build_object('genres',artist.profile->'genres','connections',artist.profile->'connections',
                                'type',coalesce(artist.profile->>'type',excluded.profile->>'type'))
                        ELSE '{}'::jsonb END || jsonb_build_object(
                        'photo', coalesce(nullif(excluded.profile->'photo','null'::jsonb),artist.profile->'photo'),
                        'article',coalesce(nullif(excluded.profile->'article','null'::jsonb),artist.profile->'article')
                    )`,
                },
            })
            .returning({ id: artist.id });

        const artistId = row!.id;
        profileWritten = true;
        if (
            imageUrl &&
            !profile.photo?.deezerId &&
            process.env.IMAGES_R2_BUCKET
        ) {
            void enqueueImage("artists", mb.id, imageUrl).catch(() =>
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
            // Browsing a collaborator must never transfer ownership.
            const first = rg["artist-credit"]?.[0]?.artist;
            const owner =
                first && first.id !== mbid
                    ? await upsertArtistStub(
                          first.id,
                          first.name,
                          first["sort-name"] ?? null,
                          first.disambiguation ?? null,
                      )
                    : artistId;
            const rgValues = {
                musicbrainzId: rg.id,
                artistId: owner,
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
            await saveSharedCredits(db, rg);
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

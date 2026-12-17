import {
    catalogIdentifier,
    db,
    eq,
    and,
    recording,
    artist,
    releaseGroup,
    sql,
    or,
} from "@melolist/db";

const targets = {
    recording: catalogIdentifier.recordingId,
    song: catalogIdentifier.songId,
    artist: catalogIdentifier.artistId,
    album: catalogIdentifier.albumId,
    edition: catalogIdentifier.editionId,
} as const;
type Kind = keyof typeof targets;

// Provider identifiers are opaque, including numeric or non-UUID keys.
export async function resolveExternalId(
    kind: Kind,
    provider: string,
    key: string,
) {
    const [match] = await db
        .select({ id: targets[kind] })
        .from(catalogIdentifier)
        .where(
            and(
                eq(catalogIdentifier.provider, provider),
                eq(catalogIdentifier.kind, kind),
                eq(catalogIdentifier.externalId, key),
            ),
        )
        .limit(1);
    return match?.id ?? null;
}

// Only the compatibility boundary treats bare UUIDs as possible MBIDs.
function legacy(kind: Kind, ref: string) {
    return db
        .select({ id: targets[kind] })
        .from(catalogIdentifier)
        .where(
            and(
                eq(catalogIdentifier.provider, "musicbrainz"),
                eq(catalogIdentifier.kind, kind),
                eq(catalogIdentifier.externalId, ref.toLowerCase()),
            ),
        );
}
export async function localArtist(ref: string) {
    return (
        await db
            .select()
            .from(artist)
            .where(
                or(
                    eq(artist.id, ref),
                    sql`${artist.id} = (${legacy("artist", ref)})`,
                ),
            )
            .orderBy(sql`(${artist.id}=${ref}) DESC`)
            .limit(1)
    )[0];
}
export async function localAlbum(ref: string) {
    return (
        await db
            .select()
            .from(releaseGroup)
            .where(
                or(
                    eq(releaseGroup.id, ref),
                    sql`${releaseGroup.id} = (${legacy("album", ref)})`,
                ),
            )
            .orderBy(sql`(${releaseGroup.id}=${ref}) DESC`)
            .limit(1)
    )[0];
}

// Legacy URLs can contain MBIDs. A native ID always wins.
export async function resolveRecording(ref: string) {
    const [row] = await db
        .select()
        .from(recording)
        .where(eq(recording.id, ref))
        .limit(1);
    if (row) return row;
    const id = await resolveExternalId(
        "recording",
        "musicbrainz",
        ref.toLowerCase(),
    );
    if (!id) return null;
    return (
        (
            await db
                .select()
                .from(recording)
                .where(eq(recording.id, id))
                .limit(1)
        )[0] ?? null
    );
}

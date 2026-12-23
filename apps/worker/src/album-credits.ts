import { artist, db, eq, sql } from "@melolist/db";
import type { MbReleaseGroup } from "@melolist/musicbrainz";

export async function upsertArtistStub(
    mbid: string,
    name: string,
    sortName: string | null,
    disambiguation: string | null,
): Promise<string> {
    const [inserted] = await db
        .insert(artist)
        .values({
            musicbrainzId: mbid,
            name,
            sortName,
            disambiguation,
        })
        .onConflictDoNothing({ target: artist.musicbrainzId })
        .returning({ id: artist.id });

    if (inserted) return inserted.id;

    const existing = await db
        .select({ id: artist.id })
        .from(artist)
        .where(eq(artist.musicbrainzId, mbid))
        .limit(1);
    return existing[0]!.id;
}

// Keep the connector policy aligned with importer/hybrid/shared-credits.sql.
const joint = new Set(["&", "and", "x", "+", ",", ", &", ", and"]);

export async function saveSharedCredits(
    tx: Pick<typeof db, "execute">,
    group: MbReleaseGroup,
) {
    const credits = group["artist-credit"];
    if (!credits?.length || !group["primary-type"]) return;
    const artists: string[] = [];
    let presenter: string | null = null;
    if (group["primary-type"] === "Album" || group["primary-type"] === "EP") {
        for (const credit of credits) {
            artists.push(credit.artist.id);
            const join = credit.joinphrase?.trim().toLowerCase() ?? "";
            if (
                artists.length === 1 &&
                (join === "presents" || join === "pres.")
            )
                presenter = credit.artist.id;
            else if (!joint.has(join)) break;
        }
    }
    if (new Set(artists).size < 2) {
        await tx.execute(
            sql`DELETE FROM catalog_album_credit WHERE group_mbid=${group.id}`,
        );
        return;
    }
    await tx.execute(sql`INSERT INTO catalog_album_credit AS c(group_mbid,artists,presenter)
        VALUES (${group.id}, ARRAY[${sql.join(
            artists.map((id) => sql`${id}`),
            sql`,`,
        )}]::uuid[], ${presenter})
        ON CONFLICT (group_mbid) DO UPDATE SET artists=excluded.artists,presenter=excluded.presenter,
            checked_at=NULL,producer_only=NULL
        WHERE (c.artists,c.presenter) IS DISTINCT FROM (excluded.artists,excluded.presenter)`);
}

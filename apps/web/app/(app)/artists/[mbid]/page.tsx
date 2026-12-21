import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { apiBaseUrl } from "../../../../lib/config";
import type { Catalog } from "./artist-data";
import ArtistView from "./artist-view";

export const metadata = { title: "Artist · MeloList" };

export default async function ArtistDetailPage({
    params,
}: {
    params: Promise<{ mbid: string }>;
}) {
    const { mbid } = await params;
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(mbid))
        notFound();
    const cookie = (await cookies()).toString();
    async function read(suffix: string): Promise<Catalog> {
        try {
            const response = await fetch(
                new URL(`catalog/artists/${mbid}${suffix}`, apiBaseUrl),
                {
                    headers: { cookie },
                    cache: "no-store",
                    signal: AbortSignal.timeout(7000),
                },
            );
            if (response.ok) return (await response.json()) as Catalog;
        } catch {
            /* The client retries only missing data. */
        }
        return {};
    }
    const [details, discography] = await Promise.all([
        read(""),
        read("/release-groups"),
    ]);
    return (
        <ArtistView
            key={mbid}
            mbid={mbid}
            initialArtist={details.artist ?? discography.artist ?? null}
            initialReleases={discography.releaseGroups ?? null}
        />
    );
}

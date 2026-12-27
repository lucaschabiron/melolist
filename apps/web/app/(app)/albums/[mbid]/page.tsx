import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { apiBaseUrl } from "../../../../lib/config";
import { albumIntent } from "../../../(auth)/return-path";
import AlbumView from "./album-view";
import type { AlbumData } from "./album-data";

export const metadata = { title: "Album · MeloList" };

export default async function AlbumDetailPage({
    params,
    searchParams,
}: {
    searchParams: Promise<{ edition?: string; action?: string }>;
    params: Promise<{ mbid: string }>;
}) {
    const { mbid } = await params;
    const { edition, action } = await searchParams;
    const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
    const requested =
        typeof edition === "string" && uuid.test(edition) ? edition : null;
    if (!uuid.test(mbid)) notFound();
    const cookie = (await cookies()).toString();
    let data: AlbumData | null = null;
    try {
        const r = await fetch(
            new URL(
                `catalog/release-groups/${mbid}` +
                    (requested ? "?edition=" + requested : ""),
                apiBaseUrl,
            ),
            {
                headers: { cookie },
                cache: "no-store",
                signal: AbortSignal.timeout(7000),
            },
        );
        if (r.status === 200) data = await r.json();
    } catch {
        /* The client retries when the initial request times out. */
    }
    return (
        <AlbumView
            key={mbid + (requested ?? "")}
            mbid={mbid}
            requested={requested}
            initial={data}
            intent={albumIntent(action)}
        />
    );
}

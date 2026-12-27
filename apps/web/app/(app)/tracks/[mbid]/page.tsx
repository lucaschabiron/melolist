import { AlbumSequence } from "../../../_ui/album-sequence";
import type { SequenceTrack } from "../../../../lib/public-music";
import { duration } from "../../../lib/duration";
import { TrackHeader } from "../../../_ui/music";
import { Main } from "../../../_ui/page";
import { CoverArt } from "../../../_ui/artwork";
import { TrackRating } from "./track-rating";
import { Listen } from "../../../streaming/listen";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { apiBaseUrl } from "../../../../lib/config";

type RecordingResponse = {
    sequence?: SequenceTrack[];
    recording: {
        id: string;
        mbid: string;
        title: string;
        primaryArtistCredit: string;
        lengthMs: number | null;
    };
    preview?: {
        id: string;
        title: string;
        artist: string;
        image: string;
        date?: string;
    };
    appearances: Array<{
        trackId: string;
        title: string;
        number: string | null;
        position: number;
        lengthMs: number | null;
        medium: {
            position: number;
            title: string | null;
            format: string | null;
        };
        release: {
            mbid: string;
            title: string;
            status: string | null;
            releaseDate: string | null;
            country: string | null;
        };
        releaseGroup: {
            mbid: string | null;
            title: string;
            primaryArtistCredit: string;
            artistMbid: string | null;
            year: number | null;
            coverArtUrl: string | null;
        };
    }>;
};

type TrackPageProps = {
    params: Promise<{ mbid: string }>;
    searchParams: Promise<{ edition?: string; track?: string }>;
};

function yearOf(dateString: string | null): string {
    return dateString?.slice(0, 4) ?? "--";
}

async function fetchRecording(
    mbid: string,
    edition?: string,
    track?: string,
): Promise<RecordingResponse | null> {
    const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
    if (!uuid.test(mbid)) return null;
    const endpoint = new URL(`catalog/recordings/${mbid}`, apiBaseUrl);
    if (typeof edition === "string" && uuid.test(edition))
        endpoint.searchParams.set("edition", edition);
    if (typeof track === "string" && uuid.test(track))
        endpoint.searchParams.set("track", track);
    const cookieStore = await cookies();
    const cookieHeader = cookieStore.toString();
    const response = await fetch(endpoint, {
        headers: cookieHeader ? { cookie: cookieHeader } : undefined,
        cache: "no-store",
    });

    if (response.status === 401) redirect("/login");
    if (response.status === 404) return null;
    if (!response.ok) return null;

    return (await response.json()) as RecordingResponse;
}

export const metadata = { title: "Track · MeloList" };

export default async function TrackPage({
    params,
    searchParams,
}: TrackPageProps) {
    const { mbid } = await params;
    const { edition, track } = await searchParams;
    const data = await fetchRecording(mbid, edition, track);
    if (!data) notFound();
    const albums = new Map<string, RecordingResponse["appearances"]>();
    for (const item of data.appearances) {
        const key = item.releaseGroup.mbid ?? item.trackId;
        const entries = albums.get(key) ?? [];
        entries.push(item);
        albums.set(key, entries);
    }

    const current = data.sequence?.find((t) => t.current);
    const source =
        data.appearances.find((item) => item.trackId === current?.trackId) ??
        data.appearances.find((item) => item.release.mbid === edition);
    const first = (source ?? data.appearances[0])?.releaseGroup;
    const albumId = first?.mbid ?? data.preview?.id;
    const albumTitle = first?.title ?? data.preview?.title;
    const albumHref = albumId
        ? "/albums/" +
          albumId +
          (source
              ? "?edition=" + source.release.mbid + "#track-" + source.trackId
              : "")
        : undefined;
    const year = first?.year ?? data.preview?.date?.slice(0, 4);
    const cover = first?.coverArtUrl ?? data.preview?.image;
    const count = albums.size + (data.preview ? 1 : 0);
    return (
        <Main className="ui-frame pb-24 wrap-anywhere">
            <TrackHeader
                artwork={
                    <CoverArt
                        alt=""
                        priority
                        src={cover}
                        title={
                            first?.title ??
                            data.preview?.title ??
                            data.recording.title
                        }
                        seed={
                            first?.mbid ?? data.preview?.id ?? data.recording.id
                        }
                        className="shadow-sm"
                        sizes="(min-width: 680px) 208px, 24vw"
                    />
                }
                title={data.recording.title}
                meta={[
                    "Track",
                    year,
                    data.recording.lengthMs != null &&
                        duration(data.recording.lengthMs),
                ]
                    .filter(Boolean)
                    .join(" · ")}
                artist={
                    first?.artistMbid ? (
                        <Link href={"/artists/" + first.artistMbid}>
                            {data.recording.primaryArtistCredit}
                        </Link>
                    ) : (
                        data.recording.primaryArtistCredit
                    )
                }
                album={
                    albumHref &&
                    albumTitle && (
                        <Link href={albumHref}>On {albumTitle} →</Link>
                    )
                }
            >
                <TrackRating
                    key={data.recording.id}
                    id={data.recording.id}
                    title={data.recording.title}
                />
                <Listen
                    kind="track"
                    id={data.recording.mbid}
                    title={data.recording.title}
                    artist={data.recording.primaryArtistCredit}
                />
            </TrackHeader>

            {albumTitle && (
                <AlbumSequence
                    tracks={data.sequence}
                    album={albumTitle}
                    member
                />
            )}
            {count === 0 && (
                <p className="text-muted">
                    No album editions are listed for this recording yet.
                </p>
            )}
            <section hidden={count === 0}>
                <div className="flex items-baseline justify-between gap-4 mb-5">
                    <h2 className="text-section font-semibold tracking-tight">
                        Albums and editions
                    </h2>
                    <span
                        className="text-caption text-muted"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                        {count}
                    </span>
                </div>

                <div className="border-t border-line">
                    {data.preview && (
                        <Link
                            className="flex items-center gap-4 px-3 md:px-5 py-4 hover:underline"
                            href={"/albums/" + data.preview.id}
                        >
                            <CoverArt
                                alt=""
                                src={data.preview.image}
                                title={data.preview.title}
                                seed={data.preview.id}
                                size={54}
                            />
                            <span>
                                {data.preview.title} · {data.preview.artist} →
                            </span>
                        </Link>
                    )}
                    {Array.from(albums, ([key, entries]) => {
                        const { releaseGroup: album } = entries[0]!;
                        const href = (item: (typeof entries)[number]) =>
                            `/albums/${album.mbid}?edition=${item.release.mbid}#track-${item.trackId}`;
                        const label = (item: (typeof entries)[number]) =>
                            [
                                item.medium.format,
                                item.release.country,
                                item.release.releaseDate,
                                "Disc " + item.medium.position,
                                "Track " + (item.number || item.position),
                            ]
                                .filter(Boolean)
                                .join(" · ");
                        return (
                            <div
                                key={key}
                                className="px-2 md:px-3 py-3 border-b border-line"
                            >
                                <Link
                                    prefetch={false}
                                    href={href(
                                        source && entries.includes(source)
                                            ? source
                                            : entries[0]!,
                                    )}
                                    className="flex items-center gap-3 md:gap-4 hover:underline"
                                >
                                    <CoverArt
                                        alt=""
                                        src={album.coverArtUrl}
                                        title={album.title}
                                        seed={key}
                                        size={48}
                                    />
                                    <div className="min-w-0 flex-1">
                                        <div className="text-body font-medium text-ink">
                                            {album.title}
                                        </div>
                                        <div className="text-caption text-muted">
                                            {album.primaryArtistCredit}
                                        </div>
                                        {entries.length === 1 && (
                                            <div className="text-caption text-muted">
                                                {label(entries[0]!)}
                                            </div>
                                        )}
                                    </div>
                                    <span className="text-caption text-muted">
                                        {album.year ??
                                            yearOf(
                                                entries[0]!.release.releaseDate,
                                            )}
                                    </span>
                                </Link>
                                {entries.length > 1 && (
                                    <details className="pl-[60px] md:pl-16 mt-1 text-caption text-muted">
                                        <summary className="cursor-pointer min-h-11 py-3">
                                            {entries.length} appearances
                                        </summary>
                                        {entries.map((item) => (
                                            <Link
                                                key={item.trackId}
                                                prefetch={false}
                                                className="block min-h-11 py-3 hover:underline"
                                                href={href(item)}
                                            >
                                                {item.release.title} ·{" "}
                                                {label(item)}
                                            </Link>
                                        ))}
                                    </details>
                                )}
                            </div>
                        );
                    })}
                </div>
            </section>
        </Main>
    );
}

import { TrackRating } from "./track-rating";
import { Listen } from "../../../streaming/listen";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { apiBaseUrl } from "../../../../lib/config";
import { CoverArt } from "../../_components/primitives";

type RecordingResponse = {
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
};

function formatDuration(lengthMs: number | null): string {
    if (lengthMs === null) return "--:--";
    const totalSeconds = Math.round(lengthMs / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function yearOf(dateString: string | null): string {
    return dateString?.slice(0, 4) ?? "--";
}

async function fetchRecording(mbid: string): Promise<RecordingResponse | null> {
    const cookieStore = await cookies();
    const cookieHeader = cookieStore.toString();
    const response = await fetch(
        new URL(`catalog/recordings/${mbid}`, apiBaseUrl),
        {
            headers: cookieHeader ? { cookie: cookieHeader } : undefined,
            cache: "no-store",
        },
    );

    if (response.status === 401) redirect("/login");
    if (response.status === 404) return null;
    if (!response.ok) return null;

    return (await response.json()) as RecordingResponse;
}

export default async function TrackPage({ params }: TrackPageProps) {
    const { mbid } = await params;
    const data = await fetchRecording(mbid);
    if (!data) notFound();
    const albums = new Map<string, RecordingResponse["appearances"]>();
    for (const item of data.appearances) {
        const key = item.releaseGroup.mbid ?? item.trackId;
        const entries = albums.get(key) ?? [];
        entries.push(item);
        albums.set(key, entries);
    }

    const year =
        data.appearances[0]?.releaseGroup.year ??
        data.preview?.date?.slice(0, 4);
    return (
        <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pb-24">
            <section className="pt-12 md:pt-18">
                <div className="text-caption text-muted">Track</div>
                <h1
                    className="mt-2 text-[32px] sm:text-h1 font-medium text-ink"
                    style={{ letterSpacing: "-0.02em", lineHeight: 1.05 }}
                >
                    {data.recording.title}
                </h1>
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted">
                    <span>{data.recording.primaryArtistCredit}</span>
                    <span aria-hidden="true">·</span>
                    {year && (
                        <>
                            <span>{year}</span>
                            <span aria-hidden="true">·</span>
                        </>
                    )}
                    <span>{formatDuration(data.recording.lengthMs)}</span>
                </div>
                <div className="mt-5 flex flex-wrap items-center gap-3">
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
                </div>
            </section>

            <section className="mt-12 md:mt-16">
                <div className="flex items-baseline justify-between gap-4 mb-5">
                    <h2
                        className="text-h3 font-medium"
                        style={{ letterSpacing: "-0.005em" }}
                    >
                        Appears on
                    </h2>
                    <span
                        className="text-caption text-muted"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                        {albums.size + (data.preview ? 1 : 0)}
                    </span>
                </div>

                <div className="rounded-md border-[0.5px] border-(--hairline) bg-surface overflow-hidden">
                    {data.preview && (
                        <Link
                            className="flex items-center gap-4 py-4 hover:underline"
                            href={"/albums/" + data.preview.id}
                        >
                            <CoverArt
                                alt=""
                                src={data.preview.image}
                                title={data.preview.title}
                                seed={data.preview.id}
                                size={54}
                                radius={4}
                            />
                            <span>
                                {data.preview.title} · {data.preview.artist} →
                            </span>
                        </Link>
                    )}
                    {Array.from(albums, ([key, entries]) => {
                        const { releaseGroup: album } = entries[0]!;
                        const href = (item: (typeof entries)[number]) =>
                            `/albums/${album.mbid}?edition=${item.release.mbid}`;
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
                                className="px-3 md:px-5 py-3 border-b-[0.5px] border-(--hairline) last:border-b-0"
                            >
                                <Link
                                    prefetch={false}
                                    href={href(entries[0]!)}
                                    className="flex items-center gap-3 md:gap-4 hover:underline"
                                >
                                    <CoverArt
                                        alt=""
                                        src={album.coverArtUrl}
                                        title={album.title}
                                        seed={key}
                                        size={48}
                                        radius={4}
                                    />
                                    <div className="min-w-0 flex-1">
                                        <div className="truncate text-body font-medium text-ink">
                                            {album.title}
                                        </div>
                                        <div className="truncate text-caption text-muted">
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
                                        <summary className="cursor-pointer">
                                            {entries.length} appearances
                                        </summary>
                                        {entries.map((item) => (
                                            <Link
                                                key={item.trackId}
                                                prefetch={false}
                                                className="block py-2 hover:underline"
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
        </main>
    );
}

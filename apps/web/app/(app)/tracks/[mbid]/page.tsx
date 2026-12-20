import { MusicHeader } from "../../../_ui/music";
import { Main } from "../../../_ui/page";
import { CoverArt } from "../../../_ui/artwork";
import { TrackRating } from "./track-rating";
import { Listen } from "../../../streaming/listen";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { apiBaseUrl } from "../../../../lib/config";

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
    searchParams: Promise<{ edition?: string }>;
};

function formatDuration(lengthMs: number): string {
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

export const metadata = { title: "Track · MeloList" };

export default async function TrackPage({
    params,
    searchParams,
}: TrackPageProps) {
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

    const { edition } = await searchParams;
    const source = data.appearances.find(
        (item) => item.release.mbid === edition,
    );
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
            <MusicHeader compact>
                <CoverArt
                    alt=""
                    priority
                    src={cover}
                    title={
                        first?.title ??
                        data.preview?.title ??
                        data.recording.title
                    }
                    seed={first?.mbid ?? data.preview?.id ?? data.recording.id}
                    className="shadow-sm"
                    sizes="(min-width: 680px) 208px, 24vw"
                />
                <div>
                    <div className="text-caption text-muted">
                        {[
                            "Track",
                            year,
                            data.recording.lengthMs != null &&
                                formatDuration(data.recording.lengthMs),
                        ]
                            .filter(Boolean)
                            .join(" · ")}
                    </div>
                    <h1>{data.recording.title}</h1>
                    {first?.artistMbid ? (
                        <Link
                            className="ui-artist-credit"
                            href={"/artists/" + first.artistMbid}
                        >
                            {data.recording.primaryArtistCredit}
                        </Link>
                    ) : (
                        <span className="ui-artist-credit">
                            {data.recording.primaryArtistCredit}
                        </span>
                    )}
                    {albumHref && albumTitle && (
                        <div>
                            <Link
                                className="inline-flex items-center min-h-11 font-medium text-body hover:underline"
                                href={albumHref}
                            >
                                On {albumTitle} →
                            </Link>
                        </div>
                    )}
                </div>
                <div className="ui-music-actions">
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
            </MusicHeader>

            <section hidden={count === 0}>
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
                        {count}
                    </span>
                </div>

                <div className="rounded-md border-[0.5px] border-(--hairline) bg-surface overflow-hidden">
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

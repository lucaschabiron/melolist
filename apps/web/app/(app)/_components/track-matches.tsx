import Link from "next/link";
import type { Result } from "../search-data";

export function TrackMatches({
    tracks,
    query,
    close,
}: {
    tracks: Result["matches"];
    query: string;
    close?: () => void;
}) {
    if (!tracks?.length) return null;
    return (
        <div className="ml-5 sm:ml-12 pl-4 border-l border-line text-[15px]">
            {tracks.slice(0, 2).map((song) => (
                <Link
                    key={song.id}
                    href={"/tracks/" + song.id}
                    prefetch={false}
                    className="flex items-center gap-2 min-h-11 hover:underline"
                    onClick={close}
                >
                    <span className="text-muted text-[13px]">Track</span>
                    {song.title}
                </Link>
            ))}
            {tracks.length > 2 && (
                <Link
                    href={
                        "/discover?q=" +
                        encodeURIComponent(query) +
                        "&type=songs"
                    }
                    prefetch={false}
                    onClick={close}
                    className="flex items-center min-h-11 font-medium text-action hover:underline"
                >
                    All matching tracks →
                </Link>
            )}
        </div>
    );
}

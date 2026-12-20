import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "./controls";
import { Glyph } from "./icons";

export function MusicHeader({
    compact,
    className = "",
    ...props
}: ComponentProps<"header"> & { compact?: boolean }) {
    return (
        <header
            className={"index-band ui-music " + className}
            data-compact={compact || undefined}
            {...props}
        />
    );
}

export function TrackHeader({
    artwork,
    meta,
    title,
    artist,
    album,
    children,
}: {
    artwork: ReactNode;
    meta: ReactNode;
    title: string;
    artist: ReactNode;
    album?: ReactNode;
    children: ReactNode;
}) {
    return (
        <MusicHeader compact>
            {artwork}
            <div>
                <div className="text-caption text-muted">{meta}</div>
                <h1>{title}</h1>
                <div className="ui-artist-credit">{artist}</div>
                {album && <div className="ui-record-source">{album}</div>}
            </div>
            <div className="ui-music-actions">{children}</div>
        </MusicHeader>
    );
}

// Album and artist are separate destinations, including in compact list rows.
export function ReleaseCredit({
    title,
    artist,
    mbid,
    artistMbid,
    className = "",
}: {
    title: string;
    artist: string;
    mbid: string | null;
    artistMbid: string | null;
    className?: string;
}) {
    return (
        <div className={"ui-release-credit " + className}>
            {mbid ? (
                <Link prefetch={false} title={title} href={"/albums/" + mbid}>
                    {title}
                </Link>
            ) : (
                <strong>{title}</strong>
            )}
            {artistMbid ? (
                <Link
                    prefetch={false}
                    title={artist}
                    href={"/artists/" + artistMbid}
                >
                    {artist}
                </Link>
            ) : (
                <span>{artist}</span>
            )}
        </div>
    );
}

export function RatingButton({
    kind,
    rating,
    disabled,
    onClick,
}: {
    kind: "album" | "track";
    rating: number | null | undefined;
    disabled?: boolean;
    onClick: () => void;
}) {
    return (
        <Button
            className="ui-rating"
            tone="secondary"
            disabled={disabled || rating === undefined}
            aria-haspopup="dialog"
            aria-label={
                rating != null
                    ? "Your rating " +
                      rating.toFixed(1) +
                      " out of 10. Edit " +
                      kind +
                      " rating"
                    : undefined
            }
            onClick={onClick}
        >
            <Glyph name="star" filled={rating != null} size={16} />
            {rating === undefined ? (
                "Loading rating…"
            ) : rating === null ? (
                "Rate " + kind
            ) : (
                <>
                    Your rating <strong>{rating.toFixed(1)}</strong>
                </>
            )}
        </Button>
    );
}

export function ViewSwitch({
    list,
    onChange,
}: {
    list: boolean;
    onChange: (list: boolean) => void;
}) {
    return (
        <div className="ui-view-switch" role="group" aria-label="View mode">
            <button
                type="button"
                aria-pressed={!list}
                aria-label="Grid view"
                onClick={() => onChange(false)}
            >
                <Glyph name="grid" />
            </button>
            <button
                type="button"
                aria-pressed={list}
                aria-label="List view"
                onClick={() => onChange(true)}
            >
                <Glyph name="list" />
            </button>
        </div>
    );
}

"use client";
import { Glyph } from "../../../_ui/icons";

import { useEffect, useState } from "react";
import { request, updateTrack } from "../../albums/[mbid]/album-client";
import { RatingEditor } from "../../albums/[mbid]/album-primitives";

export function TrackRating({ id, title }: { id: string; title: string }) {
    const [rating, setRating] = useState<number | null>();
    const [editing, setEditing] = useState(false);
    const [failed, setFailed] = useState(false);
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        const ctl = new AbortController();
        setRating(undefined);
        request<{ rating: number | null }>(
            `users/me/track-ratings/${id}`,
            "GET",
            undefined,
            ctl.signal,
        )
            .then(({ rating }) => {
                if (!ctl.signal.aborted) setRating(rating);
            })
            .catch(() => {
                if (!ctl.signal.aborted) setFailed(true);
            });
        return () => ctl.abort();
    }, [id, retry]);

    if (failed)
        return (
            <button
                type="button"
                className="min-h-11 cursor-pointer text-action"
                onClick={() => {
                    setFailed(false);
                    setRetry((n) => n + 1);
                }}
            >
                Couldn’t load rating. Retry
            </button>
        );
    return (
        <>
            <button
                type="button"
                className="inline-flex min-h-11 items-center gap-2 rounded-control bg-action px-4 text-body font-medium text-on-action hover:bg-action-hover cursor-pointer"
                disabled={rating === undefined}
                aria-haspopup="dialog"
                aria-label={
                    rating == null
                        ? undefined
                        : `Edit track rating, ${rating.toFixed(1)} out of 10`
                }
                onClick={() => setEditing(true)}
            >
                <Glyph name="star" filled={rating != null} />
                {rating === undefined
                    ? "Loading rating…"
                    : rating === null
                      ? "Rate track"
                      : `${rating.toFixed(1)} / 10 · Edit`}
            </button>
            {editing && rating !== undefined && (
                <RatingEditor
                    title={title}
                    initial={rating}
                    close={() => setEditing(false)}
                    save={async (value) => {
                        await updateTrack(id, value);
                        setRating(value);
                    }}
                />
            )}
        </>
    );
}

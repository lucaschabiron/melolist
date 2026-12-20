"use client";
import { RatingButton } from "../../../_ui/music";
import { Button } from "../../../_ui/controls";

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
            <Button
                tone="quiet"
                onClick={() => {
                    setFailed(false);
                    setRetry((n) => n + 1);
                }}
            >
                Couldn’t load rating. Retry
            </Button>
        );
    return (
        <>
            <RatingButton
                kind="track"
                rating={rating}
                onClick={() => setEditing(true)}
            />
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

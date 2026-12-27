"use client";
import { ratingSummary } from "../../../../lib/ratings";
import { RatingEditor } from "../../../_ui/rating";
import { RatingButton } from "../../../_ui/music";
import { Button } from "../../../_ui/controls";

import { useEffect, useState } from "react";
import { request, updateTrack } from "../../albums/[mbid]/album-client";

export function TrackRating({ id, title }: { id: string; title: string }) {
    const [rating, setRating] = useState<number | null>();
    const [scores, setScores] = useState<{
        average: number | null;
        count: number;
    }>();
    const [editing, setEditing] = useState(false);
    const [failed, setFailed] = useState(false);
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        const ctl = new AbortController();
        request<{
            rating: number | null;
            scores: { average: number | null; count: number };
        }>(`users/me/track-ratings/${id}`, "GET", undefined, ctl.signal)
            .then(({ rating, scores }) => {
                if (!ctl.signal.aborted) {
                    setRating(rating);
                    setScores(scores);
                }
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
            {scores && (
                <p className="basis-full text-body font-medium" role="status">
                    {ratingSummary(scores.average, scores.count) ??
                        "No public ratings yet"}
                </p>
            )}
            <RatingButton
                kind="track"
                rating={rating}
                onClick={() => setEditing(true)}
            />
            {editing && rating !== undefined && (
                <RatingEditor
                    track
                    title={title}
                    initial={rating}
                    close={() => setEditing(false)}
                    save={async (value) => {
                        await updateTrack(id, value);
                        setRating(value);
                        setScores(undefined);
                        setRetry((n) => n + 1);
                    }}
                />
            )}
        </>
    );
}

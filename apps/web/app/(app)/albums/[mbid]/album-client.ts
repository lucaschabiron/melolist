import { trackAction } from "../../../lib/analytics";
import { apiBaseUrl } from "../../../../lib/config";
import type {
    AlbumData,
    Community,
    ListenerState,
    LibraryUpdate,
    ReviewDraft,
} from "./album-data";
import type { Release } from "../../artists/[mbid]/artist-data";

export async function request<T>(
    path: string,
    method = "GET",
    body?: unknown,
    signal?: AbortSignal,
): Promise<T> {
    const timeout = AbortSignal.timeout(15000);
    const r = await fetch(new URL(path, apiBaseUrl), {
        method,
        credentials: "include",
        cache: "no-store",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) throw new Error(`Request failed (${r.status})`);
    return r.json();
}

export async function getAlbum(
    mbid: string,
    edition: string | null,
    signal: AbortSignal,
) {
    const data = await request<AlbumData | { jobId: string }>(
        `catalog/release-groups/${mbid}${edition ? "?edition=" + encodeURIComponent(edition) : ""}`,
        "GET",
        undefined,
        signal,
    );
    return "jobId" in data ? null : data;
}
const library = (id: string) => `users/me/library/release-groups/${id}`;
export async function addToQueue(id: string) {
    const result = await request<{ added: boolean }>(
        "users/me/backlog/" + id,
        "PUT",
    );
    if (result.added) trackAction("queue-added");
    return result;
}
export const readLibrary = (id: string) => request<ListenerState>(library(id));
export async function updateLibrary(id: string, fields: LibraryUpdate) {
    const { listenInserted } = await request<{ listenInserted: boolean }>(
        library(id),
        "PUT",
        fields,
    );
    if (listenInserted) trackAction("listen-saved");
    if (fields.favorite === true) trackAction("favorite-added");
    if (fields.wanted === true) trackAction("queue-added");
    if (fields.rating != null) trackAction("album-rated");
}
export async function saveReview(
    id: string,
    reviewId: string | undefined,
    draft: ReviewDraft,
) {
    if (reviewId) {
        await request(`users/me/reviews/${reviewId}`, "PATCH", draft);
    } else {
        const { listenInserted } = await request<{ listenInserted: boolean }>(
            `users/me/reviews/release-groups/${id}`,
            "POST",
            draft,
        );
        if (listenInserted) trackAction("listen-saved");
        trackAction("review-created");
    }
}
export const getCommunity = (
    id: string,
    sort: string,
    offset: number,
    signal: AbortSignal,
) =>
    request<Community>(
        `users/release-groups/${id}/community?limit=5&sort=${sort}&offset=${offset}`,
        "GET",
        undefined,
        signal,
    );
export const getRatings = (id: string, signal: AbortSignal) =>
    request<{
        ratings: {
            recordingId?: string;
            recordingMbid: string;
            rating: number;
        }[];
    }>(`users/me/track-ratings/release-groups/${id}`, "GET", undefined, signal);
export async function updateTrack(id: string, rating: number | null) {
    await request(
        `users/me/track-ratings/${id}`,
        rating === null ? "DELETE" : "PUT",
        rating === null ? undefined : { rating },
    );
    if (rating !== null) trackAction("track-rated");
}
export const getAlbums = (artist: string, signal: AbortSignal) =>
    request<{ releaseGroups?: Release[] }>(
        `catalog/artists/${artist}/release-groups?canonical=true`,
        "GET",
        undefined,
        signal,
    );

import { and, db, eq, userTrackRating } from "@melolist/db";
import { trackScores } from "./social";
import { resolveRecording } from "../catalog/identity";

export function ratingToDb(value: number) {
    if (!Number.isFinite(value) || value < 0 || value > 10) {
        return null;
    }
    return Math.round(value * 10);
}

export function ratingFromDb(value: number | null) {
    return value === null ? null : value / 10;
}

export function serializeTrackRating(row: {
    recordingId: string;
    recordingMbid: string | null;
    rating: number;
    updatedAt: Date;
}) {
    return {
        recordingId: row.recordingId,
        recordingMbid: row.recordingMbid ?? row.recordingId,
        rating: ratingFromDb(row.rating)!,
        updatedAt: row.updatedAt.toISOString(),
    };
}

// An edition can disappear, but its recording keeps the member's score.
export async function recordingRating(userId: string, reference: string) {
    const track = await resolveRecording(reference);
    if (!track) return null;
    const recordingId = track.id;
    const owned = and(
        eq(userTrackRating.userId, userId),
        eq(userTrackRating.recordingId, recordingId),
    );
    return {
        scores: () => trackScores(recordingId),
        async read() {
            const [row] = await db
                .select({ rating: userTrackRating.rating })
                .from(userTrackRating)
                .where(owned);
            return ratingFromDb(row?.rating ?? null);
        },
        async save(score: number) {
            const rating = ratingToDb(score);
            if (rating === null) return null;
            const updatedAt = new Date();
            const [saved] = await db
                .insert(userTrackRating)
                .values({ userId, recordingId, rating, updatedAt })
                .onConflictDoUpdate({
                    target: [
                        userTrackRating.userId,
                        userTrackRating.recordingId,
                    ],
                    set: { rating, updatedAt },
                })
                .returning();
            return serializeTrackRating(saved!);
        },
        async clear() {
            await db.delete(userTrackRating).where(owned);
        },
    };
}

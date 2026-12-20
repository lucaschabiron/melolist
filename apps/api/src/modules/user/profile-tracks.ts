import {
    db,
    sql,
    count,
    desc,
    eq,
    recording,
    userTrackRating,
} from "@melolist/db";

export function profileTrackPage(
    userId: string,
    limit: number,
    offset: number,
) {
    return db.transaction(
        async (tx) => {
            const byMember = eq(userTrackRating.userId, userId);
            // Count and fingerprint the same snapshot as the page. A changed rating can
            // move across pages without changing the count or the newest timestamp.
            const [summary] = await tx
                .select({
                    total: count(),
                    revision: sql<string>`coalesce(bit_xor(hashtextextended(concat_ws(':',
                        ${userTrackRating.recordingId}, ${userTrackRating.rating},
                        extract(epoch from ${userTrackRating.updatedAt})
                    ), 0)), 0)::text`,
                })
                .from(userTrackRating)
                .where(byMember);
            const ratingRows = await tx
                .select({
                    id: userTrackRating.id,
                    title: recording.title,
                    lengthMs: recording.lengthMs,
                    recordingId: userTrackRating.recordingId,
                    recordingMbid: userTrackRating.recordingMbid,
                    rating: userTrackRating.rating,
                    updatedAt: userTrackRating.updatedAt,
                })
                .from(userTrackRating)
                .innerJoin(
                    recording,
                    eq(recording.id, userTrackRating.recordingId),
                )
                .where(byMember)
                .orderBy(
                    desc(userTrackRating.rating),
                    desc(userTrackRating.updatedAt),
                    userTrackRating.recordingId,
                )
                .limit(limit)
                .offset(offset);
            return { ...summary!, ratingRows };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

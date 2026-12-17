import {
    and,
    db,
    desc,
    eq,
    inArray,
    sql,
    userActivity,
    userReview,
} from "@melolist/db";
import { createHash } from "node:crypto";

export async function setHidden(owner: string, id: string, hidden: boolean) {
    const changed = await db
        .update(userActivity)
        .set({ hiddenOnProfile: hidden })
        .where(and(eq(userActivity.userId, owner), eq(userActivity.id, id)))
        .returning({ id: userActivity.id });
    return changed.length === 1;
}

// Preview and execution use the same ownership checks. Lock the posts first,
// as likes and comments also serialize their writes on the activity row.
export async function removal(
    owner: string,
    kind: "activity" | "reviews",
    id: string,
    confirmation?: string,
) {
    return db.transaction(async (tx) => {
        const [review] =
            kind === "reviews"
                ? await tx
                      .select()
                      .from(userReview)
                      .where(
                          and(
                              eq(userReview.id, id),
                              eq(userReview.userId, owner),
                          ),
                      )
                      .for("update")
                : [];
        if (kind === "reviews" && !review) return null;
        const posts = await tx
            .select({ id: userActivity.id, type: userActivity.type })
            .from(userActivity)
            .where(
                and(
                    eq(userActivity.userId, owner),
                    review
                        ? eq(userActivity.reviewId, id)
                        : eq(userActivity.id, id),
                ),
            )
            .orderBy(userActivity.id)
            .for("update");
        if (!review && !posts.length) return null;
        const ids = posts.map((p) => p.id);
        const reactions = ids.length
            ? (
                  await tx.execute<{
                      likes: number;
                      comments: number;
                      revision: string;
                  }>(sql`
  SELECT (SELECT count(*)::int FROM activity_like WHERE activity_id IN ${ids}) as likes,
   count(*)::int as comments, coalesce(max(created_at)::text,'') as revision
  FROM activity_comment WHERE activity_id IN ${ids}
 `)
              ).rows[0]!
            : { likes: 0, comments: 0, revision: "" };
        const version = createHash("sha256")
            .update(
                JSON.stringify([
                    owner,
                    kind,
                    id,
                    review?.updatedAt,
                    posts,
                    reactions,
                ]),
            )
            .digest("hex");
        if (confirmation === undefined)
            return {
                likes: reactions.likes,
                comments: reactions.comments,
                version,
                listen: posts.some(
                    (p) => p.type === "listened" || p.type === "revisited",
                ),
            };
        if (version !== confirmation) return "changed" as const;
        if (ids.length)
            await tx.delete(userActivity).where(inArray(userActivity.id, ids));
        if (review) {
            await tx.delete(userReview).where(eq(userReview.id, id));
            // An album rating belongs to the listener, even when a review is removed.
            if (review.isMain) {
                const [previous] = await tx
                    .select({ id: userReview.id })
                    .from(userReview)
                    .where(
                        and(
                            eq(userReview.userId, owner),
                            eq(
                                userReview.releaseGroupId,
                                review.releaseGroupId,
                            ),
                        ),
                    )
                    .orderBy(desc(userReview.createdAt), desc(userReview.id))
                    .limit(1);
                if (previous)
                    await tx
                        .update(userReview)
                        .set({ isMain: true })
                        .where(eq(userReview.id, previous.id));
            }
        }
        return { ok: true } as const;
    });
}

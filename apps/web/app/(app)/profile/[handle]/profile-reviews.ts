import type { ProfileReviewItem } from "./profile-view";

export function afterReviewDeletion(
    items: readonly ProfileReviewItem[],
    deleted: ProfileReviewItem,
) {
    const remaining = items.filter((item) => item.id !== deleted.id);
    const album = deleted.releaseGroup.mbid;
    if (!deleted.isMain || !album) return remaining;

    // Both pages load reviews in the API's promotion order (createdAt, id
    // descending). ReviewsTab applies the selected sort to a separate copy.
    for (const [index, item] of remaining.entries()) {
        if (item.releaseGroup.mbid !== album) continue;
        remaining[index] = { ...item, isMain: true };
        break;
    }
    return remaining;
}

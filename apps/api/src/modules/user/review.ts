export function reviewFields(
    rating: number | null,
    body: string,
    tags: string[],
) {
    if (
        rating === null ||
        rating < 0 ||
        rating > 10 ||
        !Number.isInteger(rating * 10)
    )
        return {
            error: "Use a number from 0 to 10 with up to one decimal place.",
        };
    if (!body.trim()) return { error: "Write a review before saving." };
    const labels = tags.map((tag) => tag.trim()).filter(Boolean);
    if (labels.length > 12) return { error: "Use up to 12 tags." };
    return { rating, body: body.trim(), tags: [...new Set(labels)] };
}

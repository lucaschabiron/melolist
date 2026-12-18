export function ratingSummary(average?: number | null, count?: number) {
    if (!count || average == null) return null;
    const score = average.toFixed(1);
    return count === 1
        ? `One listener rated this ${score}`
        : `${score} from ${count} ratings`;
}

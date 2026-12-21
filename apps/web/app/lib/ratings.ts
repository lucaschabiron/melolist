export function parseRating(input: string) {
    const value = input.trim().replace(",", ".");
    return /^(?:\d(?:\.\d)?|10(?:\.0)?)$/.test(value) ? Number(value) : null;
}

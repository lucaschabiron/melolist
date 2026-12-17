// Browser requests share the web origin. Server requests can use Railway's private network.
const apiUrl =
    (typeof window === "undefined" && process.env.INTERNAL_API_URL) ||
    process.env.NEXT_PUBLIC_API_URL;

if (!apiUrl) {
    throw new Error("NEXT_PUBLIC_API_URL is required.");
}

export const apiBaseUrl = new URL(apiUrl).toString();

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { apiBaseUrl } from "../../lib/config";
import type {
    ProfileLibraryItem,
    ProfileReviewItem,
    ProfileSummary,
} from "./profile/[handle]/profile-view";

type Collections = {
    library: ProfileLibraryItem;
    reviews: ProfileReviewItem;
};

export async function myLibrary() {
    const cookie = (await cookies()).toString();
    async function read<T>(path: string): Promise<T> {
        const response = await fetch(new URL(`users/${path}`, apiBaseUrl), {
            headers: { cookie },
            cache: "no-store",
        });
        if (response.status === 401) redirect("/login");
        if (!response.ok)
            throw new Error(`Could not load library data (${response.status})`);
        return response.json();
    }

    const { handle } = await read<{ handle: string | null }>("me");
    if (!handle) redirect("/settings");
    const user = encodeURIComponent(handle);

    async function page<K extends keyof Collections>(
        collection: K,
        query: string,
    ) {
        const result = await read<{ items: Collections[K][] }>(
            `${user}/${collection}?${query}`,
        );
        if (!Array.isArray(result.items))
            throw new Error("Library unavailable");
        return result.items;
    }

    // The existing filters and sorts apply to the entire collection.
    async function all<K extends keyof Collections>(collection: K) {
        const items: Collections[K][] = [];
        for (;;) {
            const batch = await page(
                collection,
                `limit=100&offset=${items.length}`,
            );
            items.push(...batch);
            if (batch.length < 100) return items;
        }
    }

    return {
        handle,
        read,
        all,
        dashboard: async () => {
            const [{ summary }, listening, reviews] = await Promise.all([
                read<{ summary: ProfileSummary }>(`${user}/library/summary`),
                page("library", "status=listening&limit=12"),
                page("reviews", "limit=3"),
            ]);
            return { summary, listening, reviews };
        },
    };
}

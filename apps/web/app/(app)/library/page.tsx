import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { apiBaseUrl } from "../../../lib/config";
import Library from "./library-view";
import type { Item } from "./library-data";

export const metadata = { title: "Library · MeloList" };

export default async function LibraryPage() {
    const response = await fetch(new URL("users/me/collection", apiBaseUrl), {
        headers: { cookie: (await cookies()).toString() },
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
    });
    if (response.status === 401) redirect("/login");
    if (!response.ok) throw new Error("Couldn’t load your library.");
    const { items, firstDuel }: { items: Item[]; firstDuel: boolean } =
        await response.json();
    return <Library items={items} firstDuel={firstDuel} />;
}

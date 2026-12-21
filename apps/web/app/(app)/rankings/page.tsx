import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { apiBaseUrl } from "../../../lib/config";
import type { Board } from "@melolist/api/rankings";
import { Rankings } from "./rankings";

export const metadata = { title: "Your rankings · MeloList" };

export default async function RankingsPage({
    searchParams,
}: {
    searchParams: Promise<{ kind?: string }>;
}) {
    const kind = (await searchParams).kind === "tracks" ? "tracks" : "albums";
    const cookie = (await cookies()).toString();
    const res = await fetch(new URL("users/me/rankings/" + kind, apiBaseUrl), {
        headers: { cookie },
        cache: "no-store",
    });
    if (res.status === 401) redirect("/login");
    if (!res.ok) throw new Error("Could not load rankings");
    const initial: Board = await res.json();
    return <Rankings key={kind} initial={initial} />;
}

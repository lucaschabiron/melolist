import { authReturn, rankingKind } from "../../../(auth)/return-path";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { apiBaseUrl } from "../../../../lib/config";
import ProfileView, {
    type ProfileActivityItem,
    type ProfileData,
    type ProfileLibraryItem,
    type ProfileReviewItem,
    type ProfileSummary,
    type ProfileTrackItem,
} from "./profile-view";

async function fetchProfile(
    handle: string,
    cookieHeader: string,
): Promise<ProfileData | null | "unauthorized"> {
    const res = await fetch(
        new URL(`users/${encodeURIComponent(handle)}`, apiBaseUrl),
        {
            headers: cookieHeader ? { cookie: cookieHeader } : undefined,
            cache: "no-store",
        },
    );
    if (res.status === 404) return null;
    if (res.status === 401) return "unauthorized";
    if (!res.ok) return null;
    return (await res.json()) as ProfileData;
}

async function apiFetch(path: string, cookieHeader: string) {
    return fetch(new URL(path, apiBaseUrl), {
        headers: cookieHeader ? { cookie: cookieHeader } : undefined,
        cache: "no-store",
    });
}

async function fetchProfileSummary(handle: string, cookieHeader: string) {
    const res = await apiFetch(
        `users/${encodeURIComponent(handle)}/library/summary`,
        cookieHeader,
    );
    if (!res.ok) return null;
    const payload = (await res.json()) as
        | { privateProfile: true; message: string }
        | { privateProfile: false; summary: ProfileSummary };
    return "summary" in payload ? payload.summary : null;
}

async function fetchProfileActivity(handle: string, cookieHeader: string) {
    const res = await apiFetch(
        `users/${encodeURIComponent(handle)}/activity?limit=10`,
        cookieHeader,
    );
    if (!res.ok) return [];
    const payload = (await res.json()) as
        | { privateProfile: true; message: string }
        | { privateProfile: false; items: ProfileActivityItem[] };
    return "items" in payload ? payload.items : [];
}

async function fetchProfilePages<T>(
    handle: string,
    cookieHeader: string,
    resource: "library" | "reviews",
) {
    const items: T[] = [];
    for (;;) {
        const res = await apiFetch(
            `users/${encodeURIComponent(handle)}/${resource}?limit=100&offset=${items.length}`,
            cookieHeader,
        );
        if (!res.ok) return [];
        const payload = (await res.json()) as { items?: T[] };
        if (!payload.items) return [];
        items.push(...payload.items);
        if (payload.items.length < 100) return items;
    }
}
async function fetchProfileTracks(handle: string, cookieHeader: string) {
    const res = await apiFetch(
        `users/${encodeURIComponent(handle)}/tracks?limit=500`,
        cookieHeader,
    );
    if (!res.ok) return [];
    const payload = (await res.json()) as
        | { privateProfile: true; message: string }
        | { privateProfile: false; items: ProfileTrackItem[] };
    return "items" in payload ? payload.items : [];
}

export default async function ProfileDetailPage({
    params,
    searchParams,
}: {
    searchParams: Promise<{ tab?: string; kind?: string }>;
    params: Promise<{ handle: string }>;
}) {
    const { handle } = await params;
    const handleLower = handle.toLowerCase();
    const query = await searchParams;
    const kind = rankingKind(query.tab, query.kind);
    const back = authReturn(
        new URLSearchParams({
            profile: handleLower,
            ...(kind && { tab: "rankings", kind }),
        }),
    );
    if (handle !== handleLower) redirect(back.destination);

    const cookieStore = await cookies();
    const cookieHeader = cookieStore.toString();

    const [result, summary, activity, library, tracks, reviews] =
        await Promise.all([
            fetchProfile(handleLower, cookieHeader),
            fetchProfileSummary(handleLower, cookieHeader),
            fetchProfileActivity(handleLower, cookieHeader),
            fetchProfilePages<ProfileLibraryItem>(
                handleLower,
                cookieHeader,
                "library",
            ),
            fetchProfileTracks(handleLower, cookieHeader),
            fetchProfilePages<ProfileReviewItem>(
                handleLower,
                cookieHeader,
                "reviews",
            ),
        ]);
    if (result === "unauthorized") redirect(back.login);
    if (!result) notFound();

    return (
        <ProfileView
            key={handleLower + (query.tab ?? "")}
            initialTab={query.tab}
            initialKind={kind}
            profile={result}
            summary={summary}
            activity={activity}
            library={library}
            tracks={tracks}
            reviews={reviews}
        />
    );
}

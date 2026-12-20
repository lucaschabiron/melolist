"use client";
import { Main } from "../../../_ui/page";
import { Avatar, CoverArt } from "../../../_ui/artwork";
import { displayDate } from "../../../lib/display-date";

import Link from "next/link";
import { ProfileRankings } from "../../rankings/list";
import { ProfileLinks } from "./connections";
import { Common, Favorites, RecentReviews, Summary } from "./overview";
import css from "./profile.module.css";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ProfileTracks, readTracks, type TrackRead } from "./profile-tracks";
import { apiBaseUrl } from "../../../../lib/config";
import { RemovalDialog } from "../../_components/removal-dialog";
import { request } from "../../albums/[mbid]/album-client";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { SectionLink } from "../../../_ui/section-link";
import { rankingKind } from "../../../(auth)/return-path";

import { type ActivityEntry, type ActivityKind } from "./profile-data";
import {
    AlbumListTab,
    ReviewsTab,
    StatsTab,
    TrackListTab,
} from "./profile-tabs";

export type PinnedReleaseGroup = {
    mbid: string;
    title: string;
    primaryArtistCredit: string;
    firstReleaseDate: string | null;
    coverArtUrl: string | null;
};

export type ProfileData = {
    handle: string;
    displayName: string;
    imageUrl: string | null;
    bio: string | null;
    location: string | null;
    isPrivate: boolean;
    joinedAt: string;
    isOwnProfile: boolean;
    privateProfile?: boolean;
    pinnedReleaseGroups: PinnedReleaseGroup[];
    requested: boolean;
    requests: number;
    social: {
        followers: number;
        following: number;
        isFollowing: boolean;
        followsYou: boolean;
    } | null;
    shelf: {
        mbid: string;
        title: string;
        artist: string;
        image: string | null;
        rating: number;
    }[];
    shared: {
        sort: "closest" | "furthest";
        page: number;
        more: boolean;
        total: number;
        items: {
            mbid: string;
            title: string;
            artist: string;
            image: string | null;
            mine: number;
            theirs: number;
        }[];
    } | null;
};

type StatBar = { label: string; count: number };

export type ProfileSummary = {
    tracksRated: number;
    recentAdditions: number;
    recentReviews: number;
    ratingDistribution: number[];
    topArtists: StatBar[];
    byDecade: StatBar[];
    byType: StatBar[];
    libraryItems: number;
    albumsRated: number;
    reviews: number;
    distinctArtists: number;
    averageRating: number | null;
    owned: number;
    statusBreakdown: Record<string, number>;
};

export type ProfileActivityItem = {
    id: string;
    type: ActivityKind;
    rating: number | null;
    status: string | null;
    reviewId: string | null;
    createdAt: string;
    releaseGroup: {
        mbid: string | null;
        title: string;
        primaryArtistCredit: string;
        artistMbid: string | null;
        year: number | null;
        coverArtUrl: string | null;
    };
};

export type ProfileLibraryItem = {
    favorite: boolean;
    id: string;
    rating: number | null;
    status: string;
    owned: boolean;
    listenedAt: string | null;
    updatedAt: string;
    releaseGroup: ProfileActivityItem["releaseGroup"];
};

export type ProfileReviewItem = {
    id: string;
    rating: number;
    body: string;
    tags: string[];
    isMain: boolean;
    createdAt: string;
    updatedAt: string;
    releaseGroup: ProfileActivityItem["releaseGroup"];
};

const TABS = [
    { id: "overview", label: "Overview" },
    { id: "albums", label: "Albums" },
    { id: "tracks", label: "Tracks" },
    { id: "rankings", label: "Rankings" },
    { id: "stats", label: "Stats" },
    { id: "reviews", label: "Reviews" },
] as const;
type TabId = (typeof TABS)[number]["id"];

function IdentityBar({ profile }: { profile: ProfileData }) {
    return (
        <section className={css.identity}>
            <div className={css.photo}>
                <Avatar
                    imageUrl={profile.imageUrl}
                    name={profile.handle}
                    seed={profile.handle}
                    size={120}
                />
            </div>
            <div className={css.details}>
                <div className={css.meta}>
                    {profile.isPrivate && <b>Private</b>}
                    {profile.social?.followsYou && <b>Follows you</b>}
                    {profile.location && <span>{profile.location}</span>}
                    <span>
                        Joined{" "}
                        {new Date(profile.joinedAt).toLocaleDateString(
                            "en-US",
                            {
                                month: "short",
                                year: "numeric",
                                timeZone: "UTC",
                            },
                        )}
                    </span>
                </div>
                <h1>{profile.handle}</h1>
                {profile.bio && <p>{profile.bio}</p>}
            </div>
            <ProfileLinks profile={profile} />
        </section>
    );
}

const ACTIVITY_VERB: Record<ActivityKind, string> = {
    rated: "rated",
    reviewed: "reviewed",
    revisited: "revisited",
    loved: "loved",
    listened: "listened to",
    owned: "added to collection",
    unowned: "removed from collection",
    status_changed: "updated",
};

function ActivityItem({
    entry,
    canDelete,
    onDelete,
}: {
    entry: ActivityEntry;
    canDelete: boolean;
    onDelete: () => void;
}) {
    const albumHref = entry.albumMbid ? `/albums/${entry.albumMbid}` : null;
    const artistHref = entry.artistMbid ? `/artists/${entry.artistMbid}` : null;
    return (
        <article className="flex items-start gap-3 py-4 border-b-[0.5px] border-(--hairline) last:border-b-0">
            <CoverArt
                src={entry.image}
                title={entry.target}
                seed={entry.albumMbid ?? entry.target}
                size={46}
            />
            <div className="min-w-0 flex-1">
                <div className="text-[14px] text-muted">
                    <span>{ACTIVITY_VERB[entry.kind]}</span>{" "}
                    {albumHref ? (
                        <Link
                            href={albumHref}
                            className="text-ink font-medium no-underline hover:underline"
                        >
                            {entry.target}
                        </Link>
                    ) : (
                        <span className="text-ink font-medium">
                            {entry.target}
                        </span>
                    )}{" "}
                    <span>by </span>
                    {artistHref ? (
                        <Link
                            href={artistHref}
                            className="text-muted no-underline hover:text-ink hover:underline"
                        >
                            {entry.artist}
                        </Link>
                    ) : (
                        <span>{entry.artist}</span>
                    )}
                    {entry.rating !== undefined && (
                        <>
                            {" · "}
                            <span
                                className="text-ink"
                                style={{
                                    fontVariantNumeric: "tabular-nums",
                                }}
                            >
                                {entry.rating.toFixed(1)}
                            </span>
                        </>
                    )}
                </div>
                {entry.snippet && (
                    <p
                        className="mt-2 text-[15px] text-ink max-w-170"
                        style={{ lineHeight: 1.5 }}
                    >
                        {entry.snippet}
                    </p>
                )}
            </div>
            <div
                className="shrink-0 text-micro text-muted pt-1"
                style={{ fontVariantNumeric: "tabular-nums" }}
            >
                {entry.date}
            </div>
            {canDelete && (
                <button
                    onClick={onDelete}
                    aria-label={"Manage activity for " + entry.target}
                    title="Manage activity"
                    className="shrink-0 mt-0.5 bg-transparent border-0 text-muted cursor-pointer p-1 transition-colors duration-120 hover:text-ink"
                >
                    <span aria-hidden="true" className="block min-w-7 min-h-7">
                        •••
                    </span>
                </button>
            )}
        </article>
    );
}

function toActivityEntry(item: ProfileActivityItem): ActivityEntry {
    return {
        kind: item.type,
        target: item.releaseGroup.title,
        artist: item.releaseGroup.primaryArtistCredit,
        albumMbid: item.releaseGroup.mbid,
        artistMbid: item.releaseGroup.artistMbid,
        rating: item.rating ?? undefined,
        image: item.releaseGroup.coverArtUrl,
        date: displayDate(item.createdAt),
    };
}

function LatestActivity({
    activity,
    canDelete,
    onDelete,
}: {
    activity: ProfileActivityItem[];
    canDelete: boolean;
    onDelete: (id: string) => void;
}) {
    return (
        <section>
            <div className="flex items-baseline justify-between mb-5">
                <h2
                    className="text-h3 font-semibold"
                    style={{ letterSpacing: "-0.005em" }}
                >
                    Latest activity
                </h2>
            </div>
            {activity.length > 0 ? (
                <div className={css.activity}>
                    {activity.map((item) => (
                        <ActivityItem
                            key={item.id}
                            entry={toActivityEntry(item)}
                            canDelete={canDelete}
                            onDelete={() => onDelete(item.id)}
                        />
                    ))}
                </div>
            ) : (
                <div className="rounded-md border-[0.5px] border-(--hairline) bg-surface px-4 py-8 text-caption text-muted text-center">
                    No activity yet.
                </div>
            )}
        </section>
    );
}

function PrivateProfile({ profile }: { profile: ProfileData }) {
    return (
        <Main className={"ui-frame " + css.page}>
            <div className={css.locked}>
                <section className="flex flex-col items-center text-center">
                    <Avatar
                        imageUrl={profile.imageUrl}
                        name={profile.handle}
                        seed={profile.handle}
                        size={112}
                    />
                    <h1
                        className="mt-6 text-[32px] sm:text-h1 font-medium text-ink"
                        style={{
                            letterSpacing: "-0.02em",
                            lineHeight: 1.05,
                        }}
                    >
                        {profile.handle}
                    </h1>
                    <p className="mt-3 text-body text-muted">Private profile</p>
                    <p role="status">
                        {profile.requested
                            ? "Request sent. You’ll see their music once they accept."
                            : "Request access to see their library, reviews and activity."}
                    </p>
                    <ProfileLinks profile={profile} />
                </section>
            </div>
        </Main>
    );
}

export default function ProfileView({
    profile,
    summary,
    activity,
    library,
    tracks,
    reviews,
}: {
    profile: ProfileData;
    summary: ProfileSummary | null;
    activity: ProfileActivityItem[];
    library: ProfileLibraryItem[];
    tracks: TrackRead;
    reviews: ProfileReviewItem[];
}) {
    const params = useSearchParams();
    const pathname = usePathname();
    const tab = TABS.find((t) => t.id === params.get("tab"))?.id ?? "overview";
    function section(id: TabId) {
        return pathname + (id === "overview" ? "" : "?tab=" + id);
    }
    const [error, setError] = useState(false);
    const router = useRouter();
    const [selected, setSelected] = useState<ProfileActivityItem | null>(null);
    const [hidden, setHidden] = useState<string | null>(null);
    async function undo() {
        if (!hidden) return;
        try {
            await request("users/me/activity/" + hidden, "PATCH", {
                hidden: false,
            });
            setError(false);
            setHidden(null);
            router.refresh();
        } catch {
            setError(true);
        }
    }
    const top = useMemo(
        () =>
            new ProfileTracks(tracks, (offset, signal) =>
                readTracks(apiBaseUrl, profile.handle, offset, { signal }),
            ),
        [tracks, profile.handle],
    );
    const trackState = useSyncExternalStore(
        top.subscribe,
        top.snapshot,
        top.snapshot,
    );
    const denied = trackState.status === "denied";
    useEffect(() => {
        if (profile.privateProfile) return;
        if (denied) {
            if (tracks !== "denied") router.refresh();
            return;
        }
        const restore = (event: PageTransitionEvent) => {
            if (event.persisted) void top.refresh();
        };
        window.addEventListener("focus", top.refresh);
        window.addEventListener("pageshow", restore);
        return () => {
            window.removeEventListener("focus", top.refresh);
            window.removeEventListener("pageshow", restore);
            top.cancel();
        };
    }, [top, profile.privateProfile, router, tracks, denied]);
    if (profile.privateProfile || denied) {
        return <PrivateProfile profile={profile} />;
    }

    return (
        <Main className={"ui-frame " + css.page}>
            <IdentityBar profile={profile} />
            <nav
                aria-label="Profile sections"
                className={"ui-tabs " + css.tabs}
                id="profile-tabs"
            >
                {TABS.map((t) => (
                    <SectionLink
                        key={t.id}
                        href={section(t.id)}
                        current={tab === t.id}
                        anchor="profile-tabs"
                    >
                        {t.label}
                    </SectionLink>
                ))}
            </nav>
            <div className={css.panel}>
                {tab === "overview" && (
                    <>
                        <Favorites profile={profile} />
                        <div className={css.columns}>
                            <div className={css.stream}>
                                <RecentReviews
                                    reviews={reviews}
                                    href={section("reviews")}
                                />
                                <LatestActivity
                                    activity={activity.filter(
                                        (a) => a.id !== hidden,
                                    )}
                                    canDelete={profile.isOwnProfile}
                                    onDelete={(id) =>
                                        setSelected(
                                            activity.find((a) => a.id === id) ??
                                                null,
                                        )
                                    }
                                />
                                {selected && (
                                    <RemovalDialog
                                        kind="activity"
                                        id={selected.id}
                                        title={selected.releaseGroup.title}
                                        close={() => setSelected(null)}
                                        done={(hide) => {
                                            setError(false);
                                            setHidden(
                                                hide ? selected.id : null,
                                            );
                                            setSelected(null);
                                        }}
                                    />
                                )}
                                {hidden && (
                                    <p role="status">
                                        Hidden from profile.{" "}
                                        <button
                                            className="underline cursor-pointer"
                                            onClick={undo}
                                        >
                                            Undo
                                        </button>
                                    </p>
                                )}
                                {error && (
                                    <p role="alert">
                                        Couldn’t restore activity. Try again.
                                    </p>
                                )}
                            </div>
                            <aside className={css.side}>
                                <Common profile={profile} />
                                <Summary
                                    data={summary}
                                    href={section("stats")}
                                />
                            </aside>
                        </div>
                    </>
                )}
                {tab === "albums" && <AlbumListTab items={library} />}
                {tab === "tracks" && (
                    <TrackListTab
                        state={trackState}
                        tracks={top}
                        handle={profile.handle}
                    />
                )}
                {tab === "rankings" && (
                    <ProfileRankings
                        key={profile.handle}
                        handle={profile.handle}
                        own={profile.isOwnProfile}
                        selectedKind={rankingKind(tab, params.get("kind"))}
                    />
                )}
                {tab === "stats" && <StatsTab summary={summary} />}
                {tab === "reviews" && (
                    <ReviewsTab
                        initialItems={reviews}
                        canManage={profile.isOwnProfile}
                    />
                )}

                <div className="h-20 md:h-32" />
            </div>
        </Main>
    );
}

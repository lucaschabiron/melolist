import Link from "next/link";
import { useState } from "react";
import { request } from "../../albums/[mbid]/album-client";
import { CoverArt, Icon } from "../../_components/primitives";
import type {
    ProfileData,
    ProfileReviewItem,
    ProfileSummary,
} from "./profile-view";
import css from "./profile.module.css";

export function Favorites({ profile }: { profile: ProfileData }) {
    const pins = profile.pinnedReleaseGroups;
    if (!pins.length && !profile.isOwnProfile) return null;
    return (
        <section className={css.favorites}>
            <div className={css.heading}>
                <h2>Pinned albums</h2>
                {profile.isOwnProfile && (
                    <Link href="/settings?tab=profile#pins">
                        <Icon name="pin" size={14} />
                        {pins.length ? "Manage pins" : "Choose albums"}
                    </Link>
                )}
            </div>
            {pins.length ? (
                <div className={css.shelf}>
                    {pins.slice(0, 4).map((pin) => (
                        <Link key={pin.mbid} href={`/albums/${pin.mbid}`}>
                            <div className={css.art}>
                                <CoverArt
                                    alt=""
                                    src={pin.coverArtUrl}
                                    title={pin.title}
                                    seed={pin.mbid}
                                    radius={9}
                                    className="w-full h-full"
                                />
                            </div>
                            <span className={css.copy}>
                                <strong>{pin.title}</strong>
                                <small>
                                    {pin.primaryArtistCredit}
                                    {pin.firstReleaseDate &&
                                        " · " +
                                            pin.firstReleaseDate.slice(0, 4)}
                                </small>
                            </span>
                            {pin.caption && (
                                <q className="mt-2 block text-body wrap-anywhere">
                                    {pin.caption}
                                </q>
                            )}
                        </Link>
                    ))}
                    {profile.isOwnProfile && pins.length < 4 && (
                        <Link
                            className={css.pinPlaceholder}
                            href="/settings?tab=profile#pins"
                        >
                            + Pin an album
                        </Link>
                    )}
                </div>
            ) : (
                <Link
                    href="/settings?tab=profile#pins"
                    className={css.invitation}
                >
                    <Icon name="plus" /> Pick up to four albums to introduce
                    yourself.
                </Link>
            )}
        </section>
    );
}

export function Common({ profile }: { profile: ProfileData }) {
    type Shared = NonNullable<ProfileData["shared"]>;
    const [result, setResult] = useState<Shared>();
    const [loading, setLoading] = useState(false);
    const [failed, setFailed] = useState(false);
    if (!profile.shared?.total) return null;
    const shared = result ?? profile.shared;
    async function compare(sort: Shared["sort"], page: number) {
        setLoading(true);
        setFailed(false);
        try {
            setResult(
                await request<Shared>(
                    `users/${encodeURIComponent(profile.handle)}/shared?sort=${sort}&page=${page}`,
                ),
            );
        } catch {
            setFailed(true);
        } finally {
            setLoading(false);
        }
    }
    if (failed || !shared.items.length)
        return (
            <section>
                <p role="alert">This comparison is unavailable.</p>
                <button
                    className="min-h-11 text-action"
                    onClick={() => compare(shared.sort, 0)}
                >
                    Try again
                </button>
            </section>
        );
    return (
        <section aria-busy={loading}>
            <div className={css.heading}>
                <h2>Rated by both of you</h2>
                <span>{shared.total}</span>
            </div>
            <div className={css.compare}>
                <div className={css.labels}>
                    <span>
                        <select
                            aria-label="Sort shared albums by score difference"
                            value={shared.sort}
                            disabled={loading}
                            onChange={(e) =>
                                compare(e.target.value as Shared["sort"], 0)
                            }
                        >
                            <option value="closest">Closest scores</option>
                            <option value="furthest">Furthest apart</option>
                        </select>
                    </span>
                    <span>You</span>
                    <span title={profile.handle}>Them</span>
                </div>
                {shared.items.map((g) => (
                    <Link key={g.mbid} href={`/albums/${g.mbid}`}>
                        <CoverArt
                            alt=""
                            src={g.image}
                            title={g.title}
                            seed={g.mbid}
                            size={44}
                            radius={5}
                        />
                        <span className={css.copy}>
                            <strong>{g.title}</strong>
                            <small>{g.artist}</small>
                        </span>
                        <b>{g.mine.toFixed(1)}</b>
                        <b>{g.theirs.toFixed(1)}</b>
                    </Link>
                ))}
            </div>
            {(shared.page > 0 || shared.more) && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-action">
                    <button
                        className="min-h-11 disabled:text-muted disabled:opacity-60"
                        disabled={loading || shared.page === 0}
                        onClick={() => compare(shared.sort, shared.page - 1)}
                    >
                        Previous
                    </button>
                    <span role="status" className="text-muted">
                        Page {shared.page + 1}
                    </span>
                    <button
                        className="min-h-11 disabled:text-muted disabled:opacity-60"
                        disabled={loading || !shared.more}
                        onClick={() => compare(shared.sort, shared.page + 1)}
                    >
                        Next
                    </button>
                </div>
            )}
        </section>
    );
}

export function Summary({
    data,
    open,
}: {
    data: ProfileSummary | null;
    open: () => void;
}) {
    if (!data?.libraryItems) return null;
    return (
        <section>
            <div className={css.heading}>
                <h2>Library</h2>
                <button onClick={open}>
                    All stats <Icon name="chev-right" size={13} />
                </button>
            </div>
            <div className={css.numbers}>
                {[
                    [data.libraryItems, "Releases"],
                    [data.distinctArtists, "Artists"],
                    [data.reviews, "Reviews"],
                ].map(([value, label]) => (
                    <div key={label}>
                        <strong>{value}</strong>
                        <small>{label}</small>
                    </div>
                ))}
            </div>
        </section>
    );
}

export function RecentReviews({
    reviews,
    open,
}: {
    reviews: ProfileReviewItem[];
    open: () => void;
}) {
    if (!reviews.length) return null;
    return (
        <section>
            <div className={css.heading}>
                <h2>Latest reviews</h2>
                <button onClick={open}>
                    All reviews <Icon name="chev-right" size={13} />
                </button>
            </div>
            {reviews.slice(0, 2).map((r) => {
                const g = r.releaseGroup;
                return (
                    <article className={css.review} key={r.id}>
                        <button onClick={open}>
                            <CoverArt
                                alt=""
                                src={g.coverArtUrl}
                                title={g.title}
                                seed={g.mbid ?? g.title}
                                size={58}
                                radius={6}
                            />
                            <span className={css.copy}>
                                <strong>{g.title}</strong>
                                <small>{g.primaryArtistCredit}</small>
                            </span>
                            <b>{r.rating.toFixed(1)}</b>
                        </button>
                        <p>{r.body}</p>
                    </article>
                );
            })}
        </section>
    );
}

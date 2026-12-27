"use client";
import type { AlbumIntent } from "../../../(auth)/return-path";
import { RatingEditor } from "../../../_ui/rating";
import { RetryNotice, Button } from "../../../_ui/controls";
import { MusicHeader, RatingButton } from "../../../_ui/music";
import { Main, PageNotice } from "../../../_ui/page";
import { Avatar, CoverArt } from "../../../_ui/artwork";
import { Glyph, Icon, StatusGlyph } from "../../../_ui/icons";
import { Listen } from "../../../streaming/listen";
import { useSession } from "../../../lib/auth-client";
import { trackAction } from "../../../lib/analytics";
import { catalogKey } from "../../catalog-key";
import { ListenSaved, type SavedListen } from "../../library/listen-editor";
import { diaryLink, hasReviewOrDiaryEntry } from "../../library/library-data";
import { AlbumActions, type Action } from "../../library/actions";
import { ratingSummary } from "../../../../lib/ratings";
import { RemovalDialog } from "../../_components/removal-dialog";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import {
    cover,
    sortDiscography,
    type Release,
} from "../../artists/[mbid]/artist-data";
import {
    type AlbumData,
    type Community,
    type LibraryUpdate,
    type ListenerState,
    type Review,
    metrics,
    dateLabel,
    releaseLabel,
} from "./album-data";
import {
    getAlbum,
    getAlbums,
    getCommunity,
    readLibrary,
    saveReview,
    updateLibrary,
} from "./album-client";
import { Artwork, ReviewEditor } from "./album-primitives";
import { Tracklist } from "./tracklist";
import css from "./album.module.css";

function useAlbum(
    id: string,
    initial: AlbumData | null,
    requested: string | null,
) {
    const [data, setData] = useState(initial);
    const [retry, setRetry] = useState(0);
    const [paused, setPaused] = useState(false);
    const [edition, setEdition] = useState<string | null>(null);
    const switching = useRef<AbortController | null>(null);
    const [editionNotice, setEditionNotice] = useState("");
    const [restoring, setRestoring] = useState(true);
    useEffect(() => {
        let saved: string | null = null;
        try {
            saved =
                requested ?? sessionStorage.getItem("melolist.edition." + id);
        } catch {
            /* Optional visit preference. */
        }
        if (
            !saved ||
            (initial?.selectedRelease &&
                catalogKey(initial.selectedRelease) === saved)
        ) {
            setEdition(saved);
            setRestoring(false);
            return;
        }
        const ctl = new AbortController();
        switching.current = ctl;
        void getAlbum(id, saved, ctl.signal)
            .then((result) => {
                if (ctl.signal.aborted) return;
                if (
                    !result?.selectedRelease ||
                    catalogKey(result.selectedRelease) !== saved
                ) {
                    try {
                        sessionStorage.removeItem("melolist.edition." + id);
                    } catch {
                        /* Storage can be unavailable. */
                    }
                    setEditionNotice(
                        "Your previous edition is unavailable. Showing the default tracklist.",
                    );
                    return;
                }
                setEdition(saved);
                setData(result);
            })
            .catch(() => {
                if (!ctl.signal.aborted)
                    setEditionNotice(
                        "Couldn’t load your previous edition. Choose another edition or try again.",
                    );
            })
            .finally(() => {
                if (!ctl.signal.aborted) setRestoring(false);
            });
        return () => ctl.abort();
    }, [id, initial, requested]);
    const pending =
        !data ||
        data.tracksStatus === "pending" ||
        data.tracksStatus === "seeding";
    useEffect(() => () => switching.current?.abort(), []);
    useEffect(() => {
        if (restoring || (!pending && !retry)) return;
        let timer: number,
            round = 0;
        const ctl = new AbortController();
        async function poll() {
            try {
                const result = await getAlbum(id, edition, ctl.signal);
                if (ctl.signal.aborted) return;
                if (result) {
                    setData(result);
                    if (
                        result.tracksStatus === "ready" ||
                        result.tracksStatus === "failed"
                    ) {
                        setRetry(0);
                        return;
                    }
                }
            } catch {
                /* Keep earlier tracks visible through temporary failures. */
            }
            if (ctl.signal.aborted) return;
            if (++round < 12)
                timer = window.setTimeout(
                    poll,
                    Math.min(4500, 1400 + round * 400),
                );
            else setPaused(true);
        }
        timer = window.setTimeout(poll, retry ? 0 : 1300);
        return () => {
            ctl.abort();
            window.clearTimeout(timer);
        };
    }, [id, edition, pending, retry, restoring]);
    async function switchEdition(next: string) {
        switching.current?.abort();
        setRestoring(false);
        const ctl = new AbortController();
        switching.current = ctl;
        const result = await getAlbum(id, next, ctl.signal);
        if (
            !result ||
            !result.selectedRelease ||
            catalogKey(result.selectedRelease) !== next
        )
            throw new Error("Missing edition");
        if (ctl.signal.aborted) return;
        try {
            sessionStorage.setItem("melolist.edition." + id, next);
        } catch {
            /* Keep selection in memory. */
        }
        const url = new URL(window.location.href);
        url.searchParams.set("edition", next);
        window.history.replaceState({ ...window.history.state }, "", url);
        setEditionNotice("");
        setEdition(next);
        setPaused(false);
        setData(result);
    }
    return {
        data,
        paused,
        editionNotice,
        switchEdition,
        reload: () => {
            setRetry((n) => n + 1);
            setPaused(false);
        },
    };
}

function useLibrary(id: string, available: boolean) {
    const [state, setState] = useState<ListenerState | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        if (!available) return;
        let live = true;
        setError("");
        void readLibrary(id)
            .then((s) => {
                if (live) setState(s);
            })
            .catch(() => {
                if (live) setError("Couldn’t load your library.");
            });
        return () => {
            live = false;
        };
    }, [id, available, retry]);
    async function change(write: () => Promise<unknown>) {
        if (busy || !state) throw new Error("Library unavailable");
        setBusy(true);
        setError("");
        try {
            await write();
        } catch (e) {
            setError("Couldn’t save your changes. Please try again.");
            setBusy(false);
            throw e;
        }
        try {
            const refreshed = await readLibrary(id);
            if (!state.libraryItem && refreshed.libraryItem)
                trackAction("library-added");
            setState(refreshed);
        } catch {
            setState(null);
            setError("Saved. Reload your library to see the update.");
        } finally {
            setBusy(false);
        }
    }
    const save = (fields: LibraryUpdate) =>
        change(() => updateLibrary(id, fields));
    return {
        state,
        disabled: busy || !state,
        busy,
        error,
        save,
        change,
        reload: () => setRetry((n) => n + 1),
    };
}

function ReviewText({ review }: { review: Review }) {
    return (
        <div className={css.text}>
            <p>{review.body}</p>
            {!!review.tags.length && (
                <div>
                    {review.tags.map((t, i) => (
                        <span key={i}>{t}</span>
                    ))}
                </div>
            )}
        </div>
    );
}

function Reviews({
    id,
    onScores,
    refresh,
}: {
    refresh: number;
    id: string;
    onScores: (scores: Community["scores"]) => void;
}) {
    const [sort, setSort] = useState("newest");
    const [offset, setOffset] = useState(0);
    const [data, setData] = useState<Community | null>(null);
    const [loadedOffset, setLoadedOffset] = useState<number | null>(null);
    const loading = loadedOffset !== offset || !data;
    const [error, setError] = useState(false);
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        const ctl = new AbortController();
        setError(false);
        void getCommunity(id, sort, offset, ctl.signal)
            .then((result) => {
                if (!ctl.signal.aborted) {
                    setData(result);
                    setLoadedOffset(offset);
                    onScores(result.scores);
                }
            })
            .catch(() => {
                if (!ctl.signal.aborted) setError(true);
            });
        return () => ctl.abort();
    }, [id, sort, offset, retry, onScores, refresh]);
    return (
        <section className={css.reviews}>
            <div className={css.sectionHead}>
                <h2>Other listeners</h2>
                {data && (data.items.length > 1 || offset > 0) && (
                    <select
                        aria-label="Sort reviews"
                        value={sort}
                        onChange={(e) => {
                            setSort(e.target.value);
                            setOffset(0);
                            setData(null);
                        }}
                    >
                        <option value="newest">Newest first</option>
                        <option value="highest">Highest rated</option>
                        <option value="lowest">Lowest rated</option>
                    </select>
                )}
            </div>
            {error ? (
                <RetryNotice onRetry={() => setRetry((n) => n + 1)}>
                    Couldn’t load reviews.
                </RetryNotice>
            ) : loading || !data ? (
                <p role="status" className={css.empty}>
                    Loading reviews…
                </p>
            ) : data.items.length === 0 ? (
                <p className={css.empty}>
                    No public reviews from other listeners yet.
                </p>
            ) : (
                data.items.map((review) => (
                    <article key={review.id} className={css.review}>
                        <div>
                            <Link
                                prefetch={false}
                                href={`/profile/${encodeURIComponent(review.handle)}`}
                            >
                                <Avatar
                                    imageUrl={review.image}
                                    name={review.handle}
                                    seed={review.handle}
                                    size={32}
                                />{" "}
                                {"@"}
                                {review.handle}
                            </Link>
                            <time>{dateLabel(review.createdAt)}</time>
                            <strong>
                                <Glyph name="star" size={14} filled />
                                {review.rating.toFixed(1)}
                            </strong>
                        </div>
                        <ReviewText review={review} />
                    </article>
                ))
            )}
            {data && (offset > 0 || data.hasMore) && (
                <div className={css.pager}>
                    <button
                        disabled={loading || error || !offset}
                        onClick={() => setOffset(offset - 5)}
                    >
                        Previous
                    </button>
                    <span>Page {1 + offset / 5}</span>
                    <button
                        disabled={loading || error || !data.hasMore}
                        onClick={() => setOffset(offset + 5)}
                    >
                        Next
                    </button>
                </div>
            )}
        </section>
    );
}

function More({
    artist,
    id,
}: {
    artist: NonNullable<AlbumData["artist"]>;
    id: string;
}) {
    const [albums, setAlbums] = useState<Release[]>([]);
    const artistId = catalogKey(artist);
    useEffect(() => {
        if (!artistId) return;
        const ctl = new AbortController();
        void getAlbums(artistId, ctl.signal)
            .then((r) => {
                if (!ctl.signal.aborted && r.releaseGroups)
                    setAlbums(
                        sortDiscography(
                            r.releaseGroups.filter(
                                (a) => a.musicbrainzId !== id && a.id !== id,
                            ),
                            "editions",
                        ).slice(0, 5),
                    );
            })
            .catch(() => {
                /* The artist page remains accessible from the header. */
            });
        return () => ctl.abort();
    }, [id, artistId]);
    if (!albums.length) return null;
    return (
        <section className={css.more}>
            <div className={css.sectionHead}>
                <h2>More from {artist.name}</h2>
                <Link prefetch={false} href={`/artists/${artistId}`}>
                    Discography <Icon name="chev-right" size={15} />
                </Link>
            </div>
            <div className={css.shelves}>
                {albums.map((a) => (
                    <Link
                        key={catalogKey(a)}
                        prefetch={false}
                        href={`/albums/${catalogKey(a)}`}
                    >
                        <CoverArt
                            alt=""
                            title={a.title}
                            src={cover(a)}
                            seed={catalogKey(a)}
                            className="w-full aspect-square"
                        />
                        <strong>{a.title}</strong>
                        <span>{a.firstReleaseDate?.slice(0, 4)}</span>
                    </Link>
                ))}
            </div>
        </section>
    );
}

export default function AlbumView({
    mbid,
    initial,
    requested,
    intent,
}: {
    intent?: AlbumIntent;
    requested: string | null;
    mbid: string;
    initial: AlbumData | null;
}) {
    const { data, paused, editionNotice, reload, switchEdition } = useAlbum(
        mbid,
        initial,
        requested,
    );
    const {
        state,
        disabled,
        error,
        change,
        save,
        reload: loadLibrary,
    } = useLibrary(mbid, !!data);
    const [modal, setModal] = useState<
        "score" | "review" | "delete" | "library" | null
    >(null);
    const { data: session } = useSession();
    const username = session?.user.username;
    const albumId = data?.releaseGroup.id;
    useEffect(() => {
        if (!username || !albumId) return;
        try {
            sessionStorage.setItem("melolist.lastAlbum." + username, albumId);
        } catch {
            // Home still offers search when storage is disabled.
        }
    }, [albumId, username]);
    const [action, setAction] = useState<Action>("menu");
    const [scores, setScores] = useState<Community["scores"] | null>(null);
    const [selected, setSelected] = useState<Review | null>(null);
    const [message, setMessage] = useState("");
    const [logged, setLogged] =
        useState<Pick<SavedListen, "id" | "date" | "rating">>();
    const [refresh, setRefresh] = useState(0);
    const resumed = useRef(false);
    useEffect(() => {
        if (!intent || !state || resumed.current) return;
        const url = new URL(window.location.href);
        if (url.searchParams.get("action") !== intent) return;
        resumed.current = true;
        url.searchParams.delete("action");
        window.history.replaceState(window.history.state, "", url);
        if (state.libraryItem?.archived) return;
        if (intent === "listen") setAction("listen");
        setModal(
            intent === "listen"
                ? "library"
                : intent === "rate"
                  ? "score"
                  : "review",
        );
    }, [intent, state]);
    function saved(message: string, fields: LibraryUpdate) {
        const { logId, listenedAt, rating, archived } = fields;
        setLogged(
            logId && listenedAt
                ? { id: logId, date: listenedAt, rating }
                : undefined,
        );
        if (rating !== undefined || archived !== undefined) {
            setScores(null);
            setRefresh((n) => n + 1);
        }
        setMessage(message);
    }
    function manage(next: Action) {
        setAction(next);
        setModal("library");
    }

    const close = () => setModal(null);
    if (!data && paused)
        return (
            <PageNotice
                title="Album unavailable"
                actions={<Button onClick={reload}>Try again</Button>}
            >
                We couldn’t load this album. Try again or find another record.
            </PageNotice>
        );
    if (!data)
        return (
            <Main className={"ui-frame " + css.page}>
                <div role="status" className={css.loading}>
                    Loading album…
                    <div />
                    <div />
                    <div />
                </div>
            </Main>
        );
    const { releaseGroup: album, artist } = data;
    const { count, runtime } = metrics(data.media);
    const info = [
        releaseLabel(album),
        album.firstReleaseDate?.slice(0, 4),
        count ? `${count} ${count === 1 ? "track" : "tracks"}` : null,
        runtime,
    ].filter(Boolean);
    const item = state?.libraryItem;
    const review = state?.mainReview ?? null;
    const score = item?.rating ?? null;
    const credit = album.primaryArtistCredit || artist?.name;
    const history = state?.history ?? [];
    const changes = state?.ratingChanges ?? [];
    const impression = history.find((entry) => entry.note);
    const previous = changes[0]?.previous;
    const showChange = previous != null && score != null && previous !== score;
    const hasEntries = hasReviewOrDiaryEntry(state);
    const hasHistory = hasEntries || changes.length > 0;
    function commit(fields: LibraryUpdate) {
        setMessage("");
        void save(fields).catch(() => {});
    }
    return (
        <Main className={"ui-frame " + css.page}>
            <MusicHeader className={css.hero}>
                <Artwork album={album} />
                <div className={css.identity}>
                    <div className={css.meta}>
                        {info.map((text, i) => (
                            <span key={i}>{text}</span>
                        ))}
                    </div>
                    <h1
                        className={
                            album.title.length > 42
                                ? css.long
                                : album.title.length > 19
                                  ? css.medium
                                  : ""
                        }
                    >
                        {album.title}
                    </h1>
                    <div className={css.byline}>
                        {artist ? (
                            <Link
                                prefetch={false}
                                className={"ui-artist-credit " + css.artist}
                                href={`/artists/${catalogKey(artist)}`}
                            >
                                {credit}
                            </Link>
                        ) : (
                            <div className={"ui-artist-credit " + css.artist}>
                                {credit}
                            </div>
                        )}
                        {!item?.archived && (
                            <button
                                type="button"
                                className={css.shortcut}
                                aria-label="Favorite"
                                title="Favorite"
                                disabled={disabled}
                                aria-pressed={!!item?.favorite}
                                onClick={() =>
                                    commit({ favorite: !item?.favorite })
                                }
                            >
                                <StatusGlyph
                                    kind="loved"
                                    filled={!!item?.favorite}
                                    size={20}
                                />
                            </button>
                        )}
                        <Listen
                            kind="album"
                            id={catalogKey(album)}
                            title={album.title}
                            artist={credit}
                        />
                    </div>
                    {!!scores?.count && (
                        <p className={css.evidence}>
                            {ratingSummary(scores.average, scores.count)}
                        </p>
                    )}
                    <div className={css.actions}>
                        {item?.archived ? (
                            <Button
                                disabled={disabled}
                                onClick={() => manage("menu")}
                            >
                                Archived <Icon name="chev-down" size={14} />
                            </Button>
                        ) : (
                            <>
                                <Button
                                    disabled={disabled}
                                    className={css.reviewAction}
                                    aria-haspopup="dialog"
                                    onClick={() => {
                                        setSelected(null);
                                        setModal("review");
                                    }}
                                >
                                    <Icon name="edit" size={18} />
                                    {review ? "New review" : "Write a review"}
                                </Button>
                                <Button
                                    tone="secondary"
                                    disabled={disabled}
                                    onClick={() => manage("listen")}
                                >
                                    Log a listen
                                </Button>
                                <RatingButton
                                    kind="album"
                                    rating={score}
                                    disabled={disabled}
                                    onClick={() => setModal("score")}
                                />
                                {!item?.heard && (
                                    <Button
                                        tone="quiet"
                                        disabled={disabled}
                                        aria-pressed={!!item?.wanted}
                                        onClick={() => {
                                            const wanted = !item?.wanted;
                                            void save({ wanted })
                                                .then(() =>
                                                    setMessage(
                                                        wanted
                                                            ? "Saved to Want to listen"
                                                            : "Removed from Want to listen",
                                                    ),
                                                )
                                                .catch(() => {});
                                        }}
                                    >
                                        {item?.wanted && (
                                            <Icon name="check" size={14} />
                                        )}
                                        Want to listen
                                    </Button>
                                )}
                                <Button
                                    tone="quiet"
                                    disabled={disabled}
                                    onClick={() => manage("menu")}
                                    aria-label="More album actions"
                                >
                                    More <Icon name="chev-down" size={14} />
                                </Button>
                            </>
                        )}
                    </div>
                </div>
            </MusicHeader>
            {item?.archived && (
                <p className={css.notice}>
                    This album is archived. Open “Archived” above to restore it
                    before making changes.
                </p>
            )}
            {message === "Listen logged" && logged && !error ? (
                <ListenSaved
                    key={logged.id}
                    entry={{
                        ...logged,
                        title: album.title,
                        mbid: catalogKey(album),
                    }}
                    dismiss={() => setMessage("")}
                    refresh={loadLibrary}
                />
            ) : (
                message &&
                !error && (
                    <p role="status" className={css.notice}>
                        {message}{" "}
                        {message === "Collection updated" && (
                            <Link href="/library?view=collection">
                                View collection →
                            </Link>
                        )}
                        {(message === "Rating updated" ||
                            message === "Marked as listened") && (
                            <Link href="/library">View albums →</Link>
                        )}
                        {message === "Listen logged" && (
                            <Link href={diaryLink(album.id)}>View diary →</Link>
                        )}
                        {message === "Saved to Want to listen" && (
                            <Link href="/library?view=want">View queue →</Link>
                        )}
                    </p>
                )
            )}
            {error && modal !== "review" && (
                <p role="alert" className={css.notice}>
                    {error}{" "}
                    {!state && <button onClick={loadLibrary}>Reload</button>}
                </p>
            )}
            {editionNotice && (
                <p role="status" className={css.notice}>
                    {editionNotice}
                </p>
            )}
            {history.length > 1 && (
                <section className={css.recap} aria-label="Listening summary">
                    <div>
                        <strong>{history.length} listens</strong> · Last
                        listened {dateLabel(history[0]!.at)}
                    </div>
                    {showChange && (
                        <div>
                            Previous rating {previous.toFixed(1)} → Now{" "}
                            <strong>{score.toFixed(1)}</strong>
                        </div>
                    )}
                    <Link href={diaryLink(album.id)}>View diary →</Link>
                </section>
            )}
            <nav className={css.jumps} aria-label="Album sections">
                <a href="#tracklist">Tracklist ↓</a>
                {hasHistory && (
                    <a href="#history">
                        {history.length === 1 && item?.listenedAt
                            ? "Last listened " + dateLabel(item.listenedAt)
                            : "Your history"}{" "}
                        ↓
                    </a>
                )}
            </nav>
            <div className={hasHistory ? css.columns : undefined}>
                <Tracklist
                    data={data}
                    switchEdition={switchEdition}
                    paused={paused}
                    reload={reload}
                />
                {hasHistory && (
                    <aside className={css.aside} id="history" tabIndex={-1}>
                        <div className={css.sectionHead}>
                            <h2>Your history</h2>
                            {!!history.length && (
                                <Link href={diaryLink(album.id)}>
                                    {history.length === 1
                                        ? "View listen"
                                        : "View all " +
                                          history.length +
                                          " listens"}{" "}
                                    →
                                </Link>
                            )}
                        </div>
                        {item?.listenedAt && (
                            <p className={css.listened}>
                                Last listened {dateLabel(item.listenedAt)}
                            </p>
                        )}
                        {impression && (
                            <div className="mt-4 text-body wrap-anywhere">
                                <span className="text-caption font-medium text-muted">
                                    Private note · {dateLabel(impression.at)}
                                </span>
                                <p className="mt-1 whitespace-pre-wrap">
                                    {impression.note}
                                </p>
                            </div>
                        )}
                        {changes.length > 0 && (
                            <details className="mt-3 border-t border-line">
                                <summary className="cursor-pointer py-3 text-body font-medium">
                                    Rating history
                                </summary>
                                <ol className="grid gap-2 text-body">
                                    {changes.map(
                                        ({ at, previous, rating }, index) => (
                                            <li
                                                key={at + index}
                                                className="flex flex-wrap justify-between gap-x-3"
                                            >
                                                <time
                                                    dateTime={at}
                                                    className="text-muted"
                                                >
                                                    {dateLabel(at)}
                                                </time>
                                                <span className="tabular-nums">
                                                    {previous !== null && (
                                                        <>
                                                            {previous.toFixed(
                                                                1,
                                                            )}{" "}
                                                            <span aria-hidden>
                                                                →
                                                            </span>
                                                            <span className="sr-only">
                                                                to
                                                            </span>{" "}
                                                        </>
                                                    )}
                                                    {rating === null
                                                        ? "Removed"
                                                        : rating.toFixed(1)}
                                                </span>
                                            </li>
                                        ),
                                    )}
                                </ol>
                                <p className="mt-2 text-caption text-muted">
                                    Only you can see these changes. Dates show
                                    when you saved each score, including
                                    imports.
                                </p>
                            </details>
                        )}
                        {state?.reviews?.map((r, index) => (
                            <details
                                key={r.id}
                                className={css.yours}
                                open={index === 0 && r.body.length <= 240}
                            >
                                <summary>
                                    <span>
                                        {index
                                            ? "Earlier review"
                                            : "Your review"}{" "}
                                        · {dateLabel(r.createdAt)} ·{" "}
                                        {r.rating.toFixed(1)}/10
                                    </span>
                                    {!index && <q>{r.body}</q>}
                                </summary>
                                <ReviewText review={r} />
                                <div className={css.manage}>
                                    <button
                                        disabled={disabled || !!item?.archived}
                                        onClick={() => {
                                            setSelected(r);
                                            setModal("review");
                                        }}
                                    >
                                        Edit
                                    </button>
                                    <button
                                        disabled={disabled || !!item?.archived}
                                        onClick={() => {
                                            setSelected(r);
                                            setModal("delete");
                                        }}
                                    >
                                        Delete
                                    </button>
                                </div>
                            </details>
                        ))}
                    </aside>
                )}
            </div>
            {album.musicbrainzId && (
                <a
                    className={css.source}
                    target="_blank"
                    rel="noreferrer"
                    href={`https://musicbrainz.org/release-group/${album.musicbrainzId}`}
                >
                    View on MusicBrainz <Icon name="external" size={13} />
                </a>
            )}
            <Reviews id={mbid} onScores={setScores} refresh={refresh} />
            {artist && <More artist={artist} id={mbid} />}
            {modal === "library" && (
                <AlbumActions
                    initial={action}
                    mbid={catalogKey(album)}
                    title={album.title}
                    item={item ?? null}
                    albumPage
                    editions={data.editions}
                    selectedEdition={
                        data.selectedRelease
                            ? catalogKey(data.selectedRelease)
                            : undefined
                    }
                    hasReviewOrDiaryEntry={hasEntries}
                    close={close}
                    save={async (fields, note) => {
                        await save(fields);
                        saved(note, fields);
                    }}
                />
            )}
            {modal === "score" && (
                <RatingEditor
                    diary
                    title={album.title}
                    initial={score}
                    close={close}
                    save={(rating, listenedAt, logId) =>
                        save({ rating, listenedAt, logId }).then(() =>
                            saved(
                                listenedAt ? "Listen logged" : "Rating updated",
                                { logId, listenedAt, rating },
                            ),
                        )
                    }
                />
            )}
            {modal === "review" && (
                <ReviewEditor
                    album={album}
                    review={selected}
                    initial={score}
                    close={close}
                    save={(draft) =>
                        change(() =>
                            saveReview(mbid, selected?.id, draft),
                        ).then(() =>
                            saved(
                                draft.listenedAt
                                    ? "Listen logged"
                                    : "Review saved",
                                {
                                    logId: draft.requestId,
                                    listenedAt: draft.listenedAt,
                                    rating: draft.rating,
                                },
                            ),
                        )
                    }
                />
            )}
            {modal === "delete" && selected && (
                <RemovalDialog
                    kind="reviews"
                    id={selected.id}
                    title={album.title}
                    close={close}
                    done={() => {
                        close();
                        setScores(null);
                        setRefresh((n) => n + 1);
                        loadLibrary();
                    }}
                />
            )}
        </Main>
    );
}

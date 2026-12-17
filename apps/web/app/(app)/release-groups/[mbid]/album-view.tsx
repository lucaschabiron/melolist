"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
    Avatar,
    CoverArt,
    Icon,
    StatusGlyph,
} from "../../_components/primitives";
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
    STATUSES,
    metrics,
    dateLabel,
    releaseLabel,
} from "./album-data";
import {
    deleteReview,
    getAlbum,
    getAlbums,
    getCommunity,
    readLibrary,
    saveReview,
    updateLibrary,
} from "./album-client";
import {
    Artwork,
    Glyph,
    Modal,
    RatingBar,
    RatingEditor,
    ReviewEditor,
    Share,
} from "./album-primitives";
import { Tracklist } from "./tracklist";
import css from "./album.module.css";

function useAlbum(id: string, initial: AlbumData | null) {
    const [data, setData] = useState(initial);
    const [retry, setRetry] = useState(0);
    const [paused, setPaused] = useState(false);
    const [edition, setEdition] = useState<string | null>(null);
    const pending =
        !data ||
        data.tracksStatus === "pending" ||
        data.tracksStatus === "seeding";
    const switching = useRef<AbortController | null>(null);
    useEffect(() => () => switching.current?.abort(), []);
    useEffect(() => {
        if (!pending && !retry) return;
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
    }, [id, edition, pending, retry]);
    async function switchEdition(next: string) {
        const ctl = new AbortController();
        switching.current = ctl;
        const result = await getAlbum(id, next, ctl.signal);
        if (!result || result.selectedRelease?.musicbrainzId !== next)
            throw new Error("Missing edition");
        setEdition(next);
        setData(result);
    }
    return {
        data,
        paused,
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
            setState(await readLibrary(id));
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

function Reviews({ id }: { id: string }) {
    const [sort, setSort] = useState("newest");
    const [offset, setOffset] = useState(0);
    const [data, setData] = useState<Community | null>(null);
    const [error, setError] = useState(false);
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        const ctl = new AbortController();
        setError(false);
        void getCommunity(id, sort, offset, ctl.signal)
            .then((result) => {
                if (!ctl.signal.aborted) setData(result);
            })
            .catch(() => {
                if (!ctl.signal.aborted) setError(true);
            });
        return () => ctl.abort();
    }, [id, sort, offset, retry]);
    return (
        <section className={css.reviews}>
            <div className={css.sectionHead}>
                <h2>Other listeners</h2>
                {data && data.scores.count > 0 && (
                    <span className={css.average}>
                        <Glyph name="star" filled size={16} />{" "}
                        {data.scores.average?.toFixed(1)}{" "}
                        <span>
                            from {data.scores.count}{" "}
                            {data.scores.count === 1 ? "rating" : "ratings"}
                        </span>
                    </span>
                )}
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
                <p role="alert" className={css.notice}>
                    Couldn’t load reviews.{" "}
                    <button onClick={() => setRetry((n) => n + 1)}>
                        Retry
                    </button>
                </p>
            ) : !data ? (
                <p className={css.empty}>Loading reviews…</p>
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
                        disabled={!offset}
                        onClick={() => setOffset((n) => n - 5)}
                    >
                        Previous
                    </button>
                    <span>Page {1 + offset / 5}</span>
                    <button
                        disabled={!data.hasMore}
                        onClick={() => setOffset((n) => n + 5)}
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
    const artistId = artist.musicbrainzId;
    useEffect(() => {
        if (!artistId) return;
        const ctl = new AbortController();
        void getAlbums(artistId, ctl.signal)
            .then((r) => {
                if (!ctl.signal.aborted && r.releaseGroups)
                    setAlbums(
                        sortDiscography(
                            r.releaseGroups.filter(
                                (a) => a.musicbrainzId !== id,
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
                        key={a.musicbrainzId}
                        prefetch={false}
                        href={`/release-groups/${a.musicbrainzId}`}
                    >
                        <CoverArt
                            title={a.title}
                            src={cover(a)}
                            seed={a.musicbrainzId}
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
}: {
    mbid: string;
    initial: AlbumData | null;
}) {
    const { data, paused, reload, switchEdition } = useAlbum(mbid, initial);
    const {
        state,
        disabled,
        busy,
        error,
        change,
        save,
        reload: loadLibrary,
    } = useLibrary(mbid, !!data);
    const [modal, setModal] = useState<
        "score" | "review" | "delete" | "library" | null
    >(null);
    const [logged, setLogged] = useState(false);
    const close = () => setModal(null);
    if (!data)
        return (
            <main className={css.page}>
                {paused ? (
                    <div className={css.empty}>
                        Couldn’t load this album.{" "}
                        <button onClick={reload}>Try again</button>
                    </div>
                ) : (
                    <div role="status" className={css.loading}>
                        Loading album…
                        <div />
                        <div />
                        <div />
                    </div>
                )}
            </main>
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
    const artistLabel = (
        <>
            {artist?.imageUrl && (
                <Avatar
                    imageUrl={artist.imageUrl}
                    name={artist.name}
                    seed={artist.name}
                    size={30}
                />
            )}
            {credit}
        </>
    );
    function commit(fields: LibraryUpdate) {
        void save(fields)
            .then(() => {
                if (fields.revisited) setLogged(true);
                close();
            })
            .catch(() => {
                /* useLibrary displays the failure. */
            });
    }
    return (
        <main className={css.page}>
            <header className={css.hero}>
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
                    {artist?.musicbrainzId ? (
                        <Link
                            prefetch={false}
                            className={css.artist}
                            href={`/artists/${artist.musicbrainzId}`}
                        >
                            {artistLabel}
                            <Icon name="chev-right" size={16} />
                        </Link>
                    ) : (
                        <div className={css.artist}>{artistLabel}</div>
                    )}
                    <div className={css.actions}>
                        <button
                            className={css.primary}
                            disabled={disabled}
                            onClick={() => setModal("library")}
                            aria-haspopup="dialog"
                        >
                            {item ? (
                                <>
                                    <StatusGlyph kind={item.status} size={16} />
                                    {
                                        STATUSES.find(
                                            (s) => s.id === item.status,
                                        )?.label
                                    }
                                </>
                            ) : (
                                <>
                                    <Icon name="plus" size={16} />
                                    Add to library
                                </>
                            )}
                            <Icon name="chev-down" size={14} />
                        </button>
                        <button
                            className={css.secondary}
                            disabled={disabled}
                            onClick={() => setModal("review")}
                        >
                            <Icon name="edit" size={15} />
                            {review ? "Edit review" : "Write review"}
                        </button>
                        <Share />
                    </div>
                </div>
            </header>
            {error && (
                <p role="alert" className={css.notice}>
                    {error}{" "}
                    {!state && <button onClick={loadLibrary}>Reload</button>}
                </p>
            )}
            <div className={css.columns}>
                <Tracklist
                    data={data}
                    switchEdition={switchEdition}
                    paused={paused}
                    reload={reload}
                />
                <aside className={css.aside}>
                    <section className={css.panel}>
                        <div className={css.scoreHead}>
                            <h2>Your rating</h2>
                            <button
                                disabled={disabled}
                                onClick={() => setModal("score")}
                                aria-label="Edit album rating"
                                title="Enter a precise rating"
                            >
                                <strong>
                                    {score == null ? "—" : score.toFixed(1)}
                                </strong>
                                <span>/ 10</span>
                                <Icon name="edit" size={14} />
                            </button>
                        </div>
                        <RatingBar
                            value={score}
                            disabled={disabled}
                            onChange={(rating) => commit({ rating })}
                        />
                        <div className={css.scale}>
                            <span>1</span>
                            <span>10</span>
                        </div>
                        <div className={css.personal}>
                            <button
                                disabled={disabled}
                                onClick={() => commit({ owned: !item?.owned })}
                                aria-pressed={!!item?.owned}
                            >
                                <Glyph name="album" />
                                {item?.owned ? "Owned" : "Mark as owned"}
                                {item?.owned && <Glyph name="check" />}
                            </button>
                            <button
                                disabled={disabled || logged}
                                onClick={() =>
                                    commit({
                                        revisited: true,
                                        listenedAt: new Date().toISOString(),
                                    })
                                }
                            >
                                <Glyph name="headphones" />
                                {logged ? "Listen logged" : "Log a listen"}
                            </button>
                        </div>
                        {item?.listenedAt && (
                            <p className={css.listened}>
                                Last listened {dateLabel(item.listenedAt)}
                            </p>
                        )}
                    </section>
                    {review && (
                        <section className={css.yours}>
                            <div className={css.scoreHead}>
                                <h2>Your review</h2>
                                <strong>
                                    <Glyph name="star" filled size={14} />
                                    {review.rating.toFixed(1)}
                                </strong>
                            </div>
                            <time>{dateLabel(review.createdAt)}</time>
                            <ReviewText review={review} />
                            <div className={css.manage}>
                                <button
                                    disabled={disabled}
                                    onClick={() => setModal("review")}
                                >
                                    Edit
                                </button>
                                <button
                                    disabled={disabled}
                                    onClick={() => setModal("delete")}
                                >
                                    Delete
                                </button>
                            </div>
                        </section>
                    )}
                    <a
                        className={css.source}
                        target="_blank"
                        rel="noreferrer"
                        href={`https://musicbrainz.org/release-group/${mbid}`}
                    >
                        View on MusicBrainz <Icon name="external" size={13} />
                    </a>
                </aside>
            </div>
            <Reviews id={mbid} />
            {artist?.musicbrainzId && <More artist={artist} id={mbid} />}
            {modal === "library" && (
                <Modal close={close} label="Library status" busy={busy}>
                    <h2>Library status</h2>
                    <p>{album.title}</p>
                    <div className={css.statuses}>
                        {STATUSES.map((s) => (
                            <button
                                type="button"
                                disabled={disabled}
                                key={s.id}
                                aria-pressed={s.id === item?.status}
                                onClick={() => {
                                    if (s.id === item?.status) close();
                                    else commit({ status: s.id });
                                }}
                            >
                                <StatusGlyph kind={s.id} size={18} />
                                {s.label}
                                {s.id === item?.status && (
                                    <Glyph name="check" />
                                )}
                            </button>
                        ))}
                    </div>
                    {error && <p role="alert">{error}</p>}
                </Modal>
            )}
            {modal === "score" && (
                <RatingEditor
                    title={album.title}
                    initial={score}
                    close={close}
                    save={(rating) => save({ rating })}
                />
            )}
            {modal === "review" && (
                <ReviewEditor
                    album={album}
                    review={review}
                    initial={score}
                    close={close}
                    save={(draft) =>
                        change(() => saveReview(mbid, review?.id, draft))
                    }
                />
            )}
            {modal === "delete" && review && (
                <Modal label="Delete review" close={close} busy={busy}>
                    <h2>Delete your review?</h2>
                    <p>
                        This will permanently delete the review for{" "}
                        {album.title}. Your previous review and rating will be
                        restored if available. Otherwise your album rating will
                        be cleared.
                    </p>
                    {error && <p role="alert">{error}</p>}
                    <div className={css.formButtons}>
                        <button
                            className={css.quiet}
                            disabled={disabled}
                            onClick={close}
                        >
                            Cancel
                        </button>
                        <button
                            disabled={disabled}
                            className={css.danger}
                            onClick={() =>
                                void change(() => deleteReview(review.id))
                                    .then(close)
                                    .catch(() => {})
                            }
                        >
                            Delete review
                        </button>
                    </div>
                </Modal>
            )}
        </main>
    );
}

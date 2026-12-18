"use client";
import { Listen } from "../../../streaming/listen";
import { trackAction } from "../../../lib/umami";
import { catalogKey } from "../../catalog-key";
import { AlbumActions, type Action } from "../../library/actions";
import { RemovalDialog } from "../../_components/removal-dialog";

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
import {
    Artwork,
    Glyph,
    RatingBar,
    RatingEditor,
    ReviewEditor,
    Share,
} from "./album-primitives";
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
        if (requested) {
            const url = new URL(window.location.href);
            url.searchParams.set("edition", next);
            window.history.replaceState(null, "", url);
        }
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
}: {
    id: string;
    onScores: (scores: Community["scores"]) => void;
}) {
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
                if (!ctl.signal.aborted) {
                    setData(result);
                    onScores(result.scores);
                }
            })
            .catch(() => {
                if (!ctl.signal.aborted) setError(true);
            });
        return () => ctl.abort();
    }, [id, sort, offset, retry, onScores]);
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
}: {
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
    const [action, setAction] = useState<Action>("menu");
    const [preset, setPreset] = useState<number | null>(null);
    const [scores, setScores] = useState<Community["scores"] | null>(null);
    const [selected, setSelected] = useState<Review | null>(null);
    const [message, setMessage] = useState("");
    function manage(next: Action) {
        setAction(next);
        setModal("library");
    }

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
    function commit(fields: LibraryUpdate) {
        setMessage("");
        void save(fields).catch(() => {});
    }
    return (
        <main className={css.page}>
            <header className={css.hero + " index-band"}>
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
                                className={css.artist}
                                href={`/artists/${catalogKey(artist)}`}
                            >
                                {credit}
                            </Link>
                        ) : (
                            <div className={css.artist}>{credit}</div>
                        )}
                        <Listen
                            kind="album"
                            id={catalogKey(album)}
                            title={album.title}
                            artist={credit}
                        />
                    </div>
                    <div className={css.actions}>
                        {item?.archived ? (
                            <button
                                className={css.primary}
                                disabled={disabled}
                                onClick={() => manage("menu")}
                            >
                                Archived <Icon name="chev-down" size={14} />
                            </button>
                        ) : (
                            <>
                                <div className={css.intent}>
                                    <button
                                        className={css.primary}
                                        disabled={disabled}
                                        onClick={() => manage("listen")}
                                    >
                                        Log a listen
                                    </button>
                                    {item?.heard ? (
                                        <button
                                            className={css.secondary}
                                            disabled={disabled}
                                            onClick={() => {
                                                setPreset(null);
                                                setModal("score");
                                            }}
                                        >
                                            {score === null
                                                ? "Rate album"
                                                : "Edit rating"}
                                        </button>
                                    ) : (
                                        <button
                                            className={css.secondary}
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
                                        </button>
                                    )}
                                    <button
                                        className={css.secondary}
                                        disabled={disabled}
                                        onClick={() => manage("menu")}
                                        aria-label="More album actions"
                                    >
                                        More <Icon name="chev-down" size={14} />
                                    </button>
                                </div>
                                <div className={css.intent}>
                                    {item?.heard && (
                                        <span className={css.heard}>
                                            <Glyph name="check" /> Listened
                                        </span>
                                    )}
                                    <button
                                        className={css.secondary}
                                        disabled={disabled}
                                        onClick={() => {
                                            setSelected(null);
                                            setModal("review");
                                        }}
                                    >
                                        <Icon name="edit" size={15} />
                                        {review ? "New review" : "Write review"}
                                    </button>
                                    <button
                                        type="button"
                                        className={css.shortcut}
                                        aria-label="Favorite"
                                        title="Favorite"
                                        disabled={disabled}
                                        aria-pressed={!!item?.favorite}
                                        onClick={() =>
                                            commit({
                                                favorite: !item?.favorite,
                                            })
                                        }
                                    >
                                        <StatusGlyph
                                            kind="loved"
                                            filled={!!item?.favorite}
                                            size={19}
                                        />
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                    <div className={css.ratings}>
                        <button
                            disabled={disabled || !!item?.archived}
                            onClick={() => {
                                setPreset(null);
                                setModal("score");
                            }}
                        >
                            {score === null ? (
                                "Rate this album"
                            ) : (
                                <>
                                    Your rating{" "}
                                    <strong>{score.toFixed(1)}</strong>
                                </>
                            )}
                        </button>
                        {scores && scores.count > 0 && (
                            <span>
                                Community{" "}
                                <strong>{scores.average?.toFixed(1)}</strong>
                                <small>
                                    {scores.count}{" "}
                                    {scores.count === 1 ? "rating" : "ratings"}
                                </small>
                            </span>
                        )}
                    </div>
                </div>
            </header>
            {item?.archived && (
                <p className={css.notice}>
                    This album is archived. Open “Archived” above to restore it
                    before making changes.
                </p>
            )}
            {message && !error && (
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
                        <Link href="/library?view=diary">View diary →</Link>
                    )}
                    {message === "Saved to Want to listen" && (
                        <Link href="/library?view=want">View queue →</Link>
                    )}
                </p>
            )}
            {error && (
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
                                disabled={disabled || !!item?.archived}
                                onClick={() => {
                                    setPreset(null);
                                    setModal("score");
                                }}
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
                            disabled={disabled || !!item?.archived}
                            onChange={(rating) => {
                                setPreset(rating);
                                setModal("score");
                            }}
                        />
                        <div className={css.scale}>
                            <span>1</span>
                            <span>10</span>
                        </div>
                        <div className={css.quick}>
                            <button
                                disabled={disabled || !!item?.archived}
                                aria-pressed={!!item?.wanted}
                                onClick={() =>
                                    commit({ wanted: !item?.wanted })
                                }
                            >
                                <StatusGlyph kind="backlog" size={17} />
                                Want to listen
                            </button>
                            <button
                                disabled={disabled || !!item?.archived}
                                aria-pressed={!!item?.owned}
                                onClick={() => manage("copies")}
                            >
                                <Glyph name="album" />
                                Collection
                            </button>
                            <button
                                disabled={disabled || !!item?.archived}
                                onClick={() => manage("lists")}
                            >
                                <Icon name="plus" size={16} />
                                Add to list
                            </button>
                            <Share />
                        </div>
                        {item?.listenedAt && (
                            <p className={css.listened}>
                                <Link href="/library?view=diary">
                                    {state?.history?.length}{" "}
                                    {state?.history?.length === 1
                                        ? "listen"
                                        : "listens"}{" "}
                                    · Last listened {dateLabel(item.listenedAt)}
                                </Link>
                            </p>
                        )}
                    </section>
                    {state?.reviews?.map((r, index) => (
                        <section key={r.id} className={css.yours}>
                            <div className={css.scoreHead}>
                                <h2>
                                    {index ? "Earlier review" : "Your review"}
                                </h2>
                                <strong>
                                    <Glyph name="star" filled size={14} />
                                    {r.rating.toFixed(1)}
                                </strong>
                            </div>
                            <time>{dateLabel(r.createdAt)}</time>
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
                        </section>
                    ))}
                    {album.musicbrainzId && (
                        <a
                            className={css.source}
                            target="_blank"
                            rel="noreferrer"
                            href={`https://musicbrainz.org/release-group/${album.musicbrainzId}`}
                        >
                            View on MusicBrainz{" "}
                            <Icon name="external" size={13} />
                        </a>
                    )}
                </aside>
            </div>
            <Reviews id={mbid} onScores={setScores} />
            {artist && <More artist={artist} id={mbid} />}
            {modal === "library" && (
                <AlbumActions
                    initial={action}
                    mbid={mbid}
                    title={album.title}
                    item={item ?? null}
                    hasHistory={
                        !!(
                            state?.reviews.length ||
                            state?.history.length ||
                            item?.listenedAt
                        )
                    }
                    close={close}
                    save={async (fields, note) => {
                        await save(fields);
                        setMessage(note);
                    }}
                />
            )}
            {modal === "score" && (
                <RatingEditor
                    diary
                    title={album.title}
                    initial={score}
                    preset={preset}
                    close={close}
                    save={(rating, listenedAt, logId) =>
                        save({ rating, listenedAt, logId }).then(() =>
                            setMessage(
                                listenedAt ? "Listen logged" : "Rating updated",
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
                            setMessage(
                                draft.listenedAt
                                    ? "Listen logged"
                                    : "Review saved",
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
                        loadLibrary();
                    }}
                />
            )}
        </main>
    );
}

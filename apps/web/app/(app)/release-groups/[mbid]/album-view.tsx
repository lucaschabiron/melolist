"use client";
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
        if (
            !result ||
            !result.selectedRelease ||
            catalogKey(result.selectedRelease) !== next
        )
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
                        href={`/release-groups/${catalogKey(a)}`}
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
}: {
    mbid: string;
    initial: AlbumData | null;
}) {
    const { data, paused, reload, switchEdition } = useAlbum(mbid, initial);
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
                    <div className={css.actions}>
                        <button
                            className={css.primary}
                            disabled={disabled}
                            onClick={() => manage("menu")}
                        >
                            {item?.archived ? (
                                "Archived"
                            ) : item?.heard ? (
                                <>
                                    <Glyph name="check" />
                                    Listened
                                </>
                            ) : item?.wanted ? (
                                "Want to listen"
                            ) : item?.owned || item?.favorite ? (
                                "Manage album"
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
                            disabled={disabled || !!item?.archived}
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
                            disabled={disabled || !!item?.archived}
                            aria-pressed={!!item?.favorite}
                            onClick={() =>
                                commit({ favorite: !item?.favorite })
                            }
                        >
                            <StatusGlyph
                                kind="loved"
                                filled={!!item?.favorite}
                                size={19}
                            />
                        </button>
                        <button
                            type="button"
                            className={css.shortcut}
                            aria-label="Log a listen"
                            title="Log a listen"
                            disabled={disabled || !!item?.archived}
                            onClick={() => manage("listen")}
                        >
                            <Glyph name="headphones" size={21} />
                        </button>
                    </div>
                    <div className={css.ratings}>
                        <button
                            disabled={disabled || !!item?.archived}
                            onClick={() => {
                                setPreset(null);
                                setModal("score");
                            }}
                        >
                            Your rating{" "}
                            <strong>{score?.toFixed(1) ?? "—"}</strong>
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
                    {message}
                </p>
            )}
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
                        save({ rating, listenedAt, logId })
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
                        change(() => saveReview(mbid, selected?.id, draft))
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

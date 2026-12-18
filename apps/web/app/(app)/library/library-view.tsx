"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
    Fragment,
    useRef,
    useEffect,
    useLayoutEffect,
    useMemo,
    useState,
    useTransition,
} from "react";
import { Avatar, CoverArt, Icon, StatusGlyph } from "../_components/primitives";
import { Glyph, Modal, today } from "../albums/[mbid]/album-primitives";
import { QuickDuel } from "../rankings/duel";
import { RatingDistribution } from "./rating-distribution";
import { AlbumActions, Lists, formats, copiesText } from "./actions";
import { request, updateLibrary } from "../albums/[mbid]/album-client";
import {
    art,
    collection,
    diaryLink,
    formatType,
    initial,
    sorts,
    ratingBins,
    copyCounts,
    stats,
    type Filters,
    type Item,
    type Listen,
    type RecordInfo,
    type Sort,
} from "./library-data";
import css from "./library.module.css";

const batch = 36;

function SymbolIcon({
    name,
}: {
    name: "grid" | "list" | "filter" | "more" | "sort";
}) {
    return (
        <svg
            aria-hidden="true"
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            {name === "grid" && (
                <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />
            )}
            {name === "list" && (
                <path d="M3 5h2m4 0h12M3 12h2m4 0h12M3 19h2m4 0h12" />
            )}
            {name === "filter" && (
                <>
                    <path d="M3 7h3m5 0h10M3 17h10m5 0h3" />
                    <circle cx="8.5" cy="7" r="2.5" />
                    <circle cx="15.5" cy="17" r="2.5" />
                </>
            )}
            {name === "sort" && <path d="M8 20V4L4 8m12-4v16l4-4" />}
            {name === "more" && (
                <path strokeWidth="4" d="M3 12h.1m8.9 0h.1m8.9 0h.1" />
            )}
        </svg>
    );
}

function Cover({ item }: { item: RecordInfo }) {
    return (
        <CoverArt
            src={art(item)}
            seed={item.mbid ?? item.title}
            title={item.title}
            className={css.art}
        />
    );
}
function Identity({ item }: { item: RecordInfo }) {
    return (
        <div className={css.identity}>
            {item.mbid ? (
                <Link
                    prefetch={false}
                    title={item.title}
                    href={`/albums/${item.mbid}`}
                >
                    {item.title}
                </Link>
            ) : (
                <strong>{item.title}</strong>
            )}
            {item.artistMbid ? (
                <Link
                    prefetch={false}
                    title={item.artist}
                    href={`/artists/${item.artistMbid}`}
                >
                    {item.artist}
                </Link>
            ) : (
                <span>{item.artist}</span>
            )}
        </div>
    );
}
function Sleeve({ item }: { item: RecordInfo }) {
    return item.mbid ? (
        <Link
            className={css.sleeve}
            href={`/albums/${item.mbid}`}
            prefetch={false}
            tabIndex={-1}
            aria-hidden="true"
        >
            <Cover item={item} />
        </Link>
    ) : (
        <div className={css.sleeve}>
            <Cover item={item} />
        </div>
    );
}
function Score({ item }: { item: Item }) {
    return (
        <span className={css.score}>
            {item.rating !== null ? (
                <>
                    <Glyph name="star" size={14} filled />
                    {item.rating.toFixed(1)}
                </>
            ) : (
                "—"
            )}
        </span>
    );
}
function RecordCard({ item, edit }: { item: Item; edit: () => void }) {
    return (
        <article className={css.item}>
            <Sleeve item={item} />
            <Identity item={item} />
            <span className={css.year}>
                {item.released?.slice(0, 4) ?? "—"}
            </span>
            <span
                className={css.state}
                data-status={item.favorite ? "loved" : ""}
            >
                {item.favorite && <StatusGlyph kind="loved" size={15} />}
                <span title={copiesText(item.copies)}>
                    {[
                        item.wanted
                            ? "Want to listen"
                            : item.plays
                              ? item.plays +
                                (item.plays === 1 ? " listen" : " listens")
                              : item.heard
                                ? "Listened"
                                : "",
                        copiesText(item.copies),
                    ]
                        .filter(Boolean)
                        .join(" · ") ||
                        (item.favorite ? "Favorite" : "Archived")}
                </span>
            </span>
            <Score item={item} />
            <span className={css.date}>
                {item.listened
                    ? new Date(item.listened).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                          timeZone: "UTC",
                      })
                    : "—"}
            </span>
            {item.mbid && (
                <button
                    type="button"
                    className={css.more}
                    aria-label={
                        "Manage " +
                        item.title +
                        " by " +
                        item.artist +
                        (item.released
                            ? " (" + item.released.slice(0, 4) + ")"
                            : "")
                    }
                    onClick={edit}
                >
                    <SymbolIcon name="more" />
                </button>
            )}
        </article>
    );
}

function History({ album }: { album: string }) {
    const router = useRouter();
    const [edit, setEdit] = useState<Listen | null>(null),
        [date, setDate] = useState(""),
        [busy, setBusy] = useState(false),
        [remove, setRemove] = useState(false),
        [failed, setFailed] = useState(false);
    async function save() {
        if (busy || !edit) return;
        setBusy(true);
        setFailed(false);
        try {
            await request("users/me/diary/" + edit.id, "PATCH", {
                date: remove ? null : date,
            });
            setEdit(null);
            setOffset(0);
            setRetry((n) => n + 1);
            router.refresh();
        } catch {
            setFailed(true);
        } finally {
            setBusy(false);
        }
    }
    const [events, setEvents] = useState<Listen[]>([]);
    const [offset, setOffset] = useState(0);
    const [more, setMore] = useState(false);
    const [pending, setPending] = useState(true);
    const [error, setError] = useState(false);
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        const ctl = new AbortController();
        setPending(true);
        setError(false);
        void request<{ items: Listen[]; hasMore: boolean }>(
            `users/me/collection/history?limit=30&offset=${offset}${album ? "&album=" + encodeURIComponent(album) : ""}`,
            "GET",
            undefined,
            ctl.signal,
        )
            .then((result) => {
                if (ctl.signal.aborted) return;
                setEvents((old) =>
                    offset ? [...old, ...result.items] : result.items,
                );
                setMore(result.hasMore);
            })
            .catch(() => {
                if (!ctl.signal.aborted) setError(true);
            })
            .finally(() => {
                if (!ctl.signal.aborted) setPending(false);
            });
        return () => ctl.abort();
    }, [offset, retry, album]);
    const day = (at: string) =>
        new Date(at).toLocaleDateString("en-US", {
            weekday: "long",
            timeZone: "UTC",
            month: "long",
            day: "numeric",
            year: "numeric",
        });
    return (
        <section className={css.history} aria-label="Listening history">
            {album && (
                <Link href="/library?view=diary" className={css.textLink}>
                    ← All diary entries
                </Link>
            )}
            {events.map((event, i) => (
                <Fragment key={event.id}>
                    {(!i || day(events[i - 1]!.at) !== day(event.at)) && (
                        <h2>{day(event.at)}</h2>
                    )}
                    <article>
                        <Sleeve item={event} />
                        <Identity item={event} />
                        <button
                            className={css.outline}
                            aria-label={"Edit listen for " + event.title}
                            onClick={() => {
                                setDate(event.at.slice(0, 10));
                                setRemove(false);
                                setFailed(false);
                                setEdit(event);
                            }}
                        >
                            Edit
                        </button>
                    </article>
                </Fragment>
            ))}
            {pending ? (
                <p role="status">Loading listens…</p>
            ) : error ? (
                <div className={css.empty} role="alert">
                    Couldn’t load your listening history.
                    <button
                        className={css.outline}
                        onClick={() => setRetry((n) => n + 1)}
                    >
                        Try again
                    </button>
                </div>
            ) : more ? (
                <button
                    className={css.load}
                    onClick={() => setOffset((n) => n + 30)}
                >
                    Show earlier listens
                </button>
            ) : !events.length ? (
                <div className={css.empty}>
                    <Glyph name="headphones" size={32} />
                    <h2>No listens logged yet</h2>
                    <p>Choose “Log a listen” on an album page to add a date.</p>
                </div>
            ) : null}
            {edit && (
                <Modal
                    label="Edit listen"
                    close={() => setEdit(null)}
                    busy={busy}
                >
                    <form
                        className={css.editDate}
                        onSubmit={(e) => {
                            e.preventDefault();
                            void save();
                        }}
                    >
                        <h3>{edit.title}</h3>
                        {!remove && (
                            <input
                                aria-label="Listen date"
                                type="date"
                                required
                                value={date}
                                max={today()}
                                onChange={(e) => setDate(e.target.value)}
                            />
                        )}
                        <p>
                            {remove
                                ? "Remove this listen from your diary? "
                                : ""}
                            Changes affect your diary only. Your rating, reviews
                            and social posts stay as they are.
                        </p>
                        <div>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => setRemove(!remove)}
                            >
                                {remove ? "Back" : "Remove…"}
                            </button>
                            <button className={css.primary} disabled={busy}>
                                {remove ? "Remove listen" : "Save date"}
                            </button>
                        </div>
                        {failed && (
                            <p role="alert">
                                Couldn’t update your diary. Try again.
                            </p>
                        )}
                    </form>
                </Modal>
            )}
        </section>
    );
}
function FindMusic() {
    return (
        <button
            className={css.primary}
            onClick={() => window.dispatchEvent(new Event("melolist:search"))}
        >
            <Icon name="plus" size={17} />
            Find music
        </button>
    );
}
const views = {
    albums: "Albums",
    want: "Want to listen",
    favorites: "Favorites",
    diary: "Diary",
    collection: "Collection",
    lists: "Lists",
    stats: "Stats",
};
type View = keyof typeof views | "archive";
const facets = {
    all: "All",
    favorite: "Favorites only",
    rated: "Rated",
    reviewed: "Reviewed",
};
function subset(items: Item[], view: View) {
    return items.filter((i) =>
        view === "archive"
            ? i.archived
            : !i.archived &&
              (view === "collection"
                  ? i.owned
                  : view === "want"
                    ? i.wanted
                    : view === "favorites"
                      ? i.favorite
                      : i.heard),
    );
}
function ArtistShelf() {
    const [artists, setArtists] = useState<
        | {
              mbid: string;
              name: string;
              image: string | null;
              average: number | null;
              rated: number;
          }[]
        | null
    >(null);
    const [error, setError] = useState(false);
    useEffect(() => {
        const ctl = new AbortController();
        void request<{ artists: NonNullable<typeof artists> }>(
            "users/me/favorite-artists",
            "GET",
            undefined,
            ctl.signal,
        )
            .then((r) => setArtists(r.artists))
            .catch(() => {
                if (!ctl.signal.aborted) setError(true);
            });
        return () => ctl.abort();
    }, []);
    return (
        <section className={css.artists}>
            <h2>Favorite artists</h2>
            {error ? (
                <p role="alert">Couldn’t load favorite artists.</p>
            ) : !artists ? (
                <p>Loading…</p>
            ) : !artists.length ? (
                <p>Tap the heart on an artist’s page to save them here.</p>
            ) : (
                <div>
                    {artists.map((a) => (
                        <Link key={a.mbid} href={"/artists/" + a.mbid}>
                            <Avatar
                                size={59}
                                imageUrl={a.image}
                                seed={a.mbid}
                                name={a.name}
                            />
                            <span>
                                <strong>{a.name}</strong>
                                <small>
                                    {a.average === null
                                        ? "No albums rated"
                                        : a.average.toFixed(1) +
                                          " avg · " +
                                          a.rated +
                                          " rated"}
                                </small>
                            </span>
                        </Link>
                    ))}
                </div>
            )}
            <h2>Favorite releases</h2>
        </section>
    );
}
function CollectionSummary({ items }: { items: Item[] }) {
    const { releases, physical, digital, other } = copyCounts(items);
    return (
        <p className="mt-4 text-body text-muted">
            {releases} distinct {releases === 1 ? "release" : "releases"} ·{" "}
            {physical} physical {physical === 1 ? "copy" : "copies"} · {digital}{" "}
            digital {digital === 1 ? "copy" : "copies"}
            {other > 0 && ` · ${other} other or unspecified`}
        </p>
    );
}

function Insights({ items }: { items: Item[] }) {
    const active = subset(items, "albums");
    const plays = items
        .filter((i) => i.plays)
        .sort((a, b) => b.plays! - a.plays!);
    const owned = subset(items, "collection");
    const artists = new Map<string, number>();
    active.forEach((i) =>
        artists.set(i.artist, (artists.get(i.artist) ?? 0) + 1),
    );
    return (
        <div className={css.insights}>
            <section>
                <h2>Rating distribution</h2>
                <RatingDistribution
                    bins={ratingBins(active)}
                    average={stats(active).average}
                />
            </section>
            <section>
                <h2>Most logged</h2>
                <p>
                    {plays.reduce((s, i) => s + i.plays!, 0)} diary entries ·{" "}
                    {plays.length} distinct releases
                </p>
                {plays.slice(0, 6).map((i) => (
                    <article key={i.id}>
                        <Sleeve item={i} />
                        <Identity item={i} />
                        <Link
                            className={css.textLink}
                            aria-label={
                                "Show " +
                                i.plays +
                                " diary entries for " +
                                i.title
                            }
                            href={diaryLink(i.mbid)}
                        >
                            {i.plays} →
                        </Link>
                    </article>
                ))}
                {!plays.length && (
                    <p>
                        Imported albums have no listening dates. Choose “Log a
                        listen” on an album to start your diary.
                    </p>
                )}
            </section>
            <section>
                <h2>Top artists</h2>
                <p>By releases listened to</p>
                {[...artists.entries()]
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 6)
                    .map(([name, n]) => (
                        <p key={name}>
                            {name}
                            <b>{n}</b>
                        </p>
                    ))}
            </section>
            <section>
                <h2>Collection by format</h2>
                <CollectionSummary items={owned} />
                {Object.entries(formats).map(([key, title]) => (
                    <p key={key}>
                        {title}
                        <b>
                            {owned.reduce(
                                (n, i) => n + (i.copies?.[key] ?? 0),
                                0,
                            )}
                        </b>
                    </p>
                ))}
            </section>
        </div>
    );
}

export default function Library({
    items: all,
    firstDuel,
}: {
    items: Item[];
    firstDuel: boolean;
}) {
    const router = useRouter();
    const params = useSearchParams();
    const current = params.get("view") ?? "albums";
    const view: View =
        current === "archive" || Object.hasOwn(views, current)
            ? (current as View)
            : "albums";
    const items = useMemo(() => subset(all, view), [all, view]);
    const heard = useMemo(() => subset(all, "albums"), [all]);
    const totals = useMemo(() => stats(heard), [heard]);
    const facet = params.get("filter") ?? "all";
    const format = params.get("format") ?? "";
    const filters: Filters = {
        ...initial,
        query: params.get("q") ?? "",
        rating: params.get("rating") ?? "",
        type: params.get("type") ?? "",
        decade: params.get("decade") ?? "",
        owned: params.get("owned") === "1",
    };
    const sort = (
        Object.hasOwn(sorts, params.get("sort") ?? "")
            ? params.get("sort")
            : "updated"
    ) as Sort;
    const count = Math.max(batch, Number(params.get("count")) || batch);
    const [moreOpen, setMoreOpen] = useState(false);
    const moreButton = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (!moreOpen) return;
        function outside(e: Event) {
            if (
                e.target instanceof Node &&
                !moreButton.current?.parentElement?.contains(e.target)
            )
                setMoreOpen(false);
        }
        document.addEventListener("pointerdown", outside);
        document.addEventListener("focusin", outside);
        return () => {
            document.removeEventListener("pointerdown", outside);
            document.removeEventListener("focusin", outside);
        };
    }, [moreOpen]);
    const album = params.get("album") ?? "";
    const [showFilters, setShowFilters] = useState(false);
    function navigate(values: Record<string, string>, reset = false) {
        const next = new URLSearchParams(reset ? "" : params.toString());
        next.delete("count");
        for (const [k, v] of Object.entries(values))
            if (v) next.set(k, v);
            else next.delete(k);
        const url = "/library" + (next.size ? "?" + next.toString() : "");
        if (reset) {
            window.history.pushState(null, "", url);
            setShowFilters(false);
            setMoreOpen(false);
        } else window.history.replaceState(null, "", url);
    }
    function change(values: Partial<Filters>) {
        navigate(
            Object.fromEntries(
                Object.entries(values).map(([k, v]) => [
                    k === "query" ? "q" : k,
                    v === true ? "1" : v === false ? "" : v,
                ]),
            ),
        );
    }
    function clear() {
        navigate({
            q: "",
            rating: "",
            type: "",
            decade: "",
            owned: "",
            filter: "",
            format: "",
        });
        setShowFilters(false);
    }

    const [list, setList] = useState(false);
    const records = useRef<HTMLElement>(null);
    const [editing, setEditing] = useState<Item | null>(null);
    const [notice, setNotice] = useState("");
    const [saving, startTransition] = useTransition();
    useEffect(() => {
        if (!notice) return;
        const timer = window.setTimeout(() => setNotice(""), 8000);
        return () => window.clearTimeout(timer);
    }, [notice]);
    useLayoutEffect(() => {
        const saved = history.state?.libraryReturn;
        if (saved) setList(saved.list);
        else {
            try {
                setList(
                    localStorage.getItem("melolist-library-view") === "list",
                );
            } catch {
                /* Storage can be disabled. Keep the grid for this visit. */
            }
            return;
        }
        // Wait for the saved layout and the URL's expanded batch to render.
        const frame = requestAnimationFrame(() => {
            const link = Array.from(
                records.current?.querySelectorAll<HTMLAnchorElement>(
                    "a[href]",
                ) ?? [],
            ).find((a) => a.tabIndex >= 0 && a.pathname === saved.path);
            if (link) {
                link.focus({ preventScroll: true });
                window.scrollBy(
                    0,
                    link.getBoundingClientRect().top - saved.top,
                );
            }
            const next = { ...history.state };
            delete next.libraryReturn;
            history.replaceState(next, "");
        });
        return () => cancelAnimationFrame(frame);
    }, []);
    const summary = useMemo(() => stats(items), [items]);
    const stack = useMemo(
        () =>
            all
                .filter(
                    (i) =>
                        i.cover &&
                        !i.archived &&
                        (i.heard || i.wanted || i.favorite || i.owned),
                )
                .slice(0, 3)
                .reverse(),
        [all],
    );
    const visible = collection(items, filters, sort).filter(
        (i) =>
            (!format || !!i.copies?.[format]) &&
            (facet === "favorite"
                ? i.favorite
                : facet === "reviewed"
                  ? i.reviewed
                  : facet === "rated"
                    ? i.rating !== null
                    : true),
    );
    const activeFilters = Array.from(
        new Set(
            [
                filters.type && formatType(filters.type),
                filters.decade,
                filters.rating === "high"
                    ? "8.0 and up"
                    : filters.rating && formatType(filters.rating),
                filters.owned && "Owned only",
                facet !== "all" &&
                    Object.hasOwn(facets, facet) &&
                    facets[facet as keyof typeof facets],
            ].filter(Boolean),
        ),
    );
    const extras = activeFilters.length;
    function onSave(message: string) {
        setEditing(null);
        setNotice(message);
        startTransition(() => router.refresh());
    }
    return (
        <main className={css.page}>
            <header className={css.hero} data-compact={heard.length > 0}>
                <div>
                    <h1 className="index-title">Your library</h1>
                    {heard.length > 0 && (
                        <div className={css.summary}>
                            <span>Albums heard · {heard.length}</span>
                            <span>
                                {totals.artists}{" "}
                                {totals.artists === 1 ? "artist" : "artists"}
                            </span>
                            {totals.average !== null && (
                                <span>
                                    <Glyph name="star" filled size={14} />
                                    {totals.average} avg
                                </span>
                            )}
                        </div>
                    )}
                    <div className={css.heroActions}>
                        <FindMusic />
                        <Link
                            className={css.desktopOnly}
                            href="/settings?tab=imports"
                        >
                            Import albums
                        </Link>
                        <button
                            aria-pressed={view === "archive"}
                            onClick={() => navigate({ view: "archive" }, true)}
                        >
                            Archive
                        </button>
                    </div>
                </div>
                {stack.length > 0 && (
                    <div className={css.stack} aria-hidden="true">
                        <div className={css.vinyl} />
                        {stack.map((item) => (
                            <div key={item.id} className={css.record}>
                                <Cover item={item} />
                            </div>
                        ))}
                    </div>
                )}
            </header>
            <div className={css.heading}>
                <nav aria-label="Library views">
                    {Object.entries(views).map(([key, label]) => (
                        <button
                            key={key}
                            className={
                                ["albums", "want", "diary"].includes(key)
                                    ? undefined
                                    : css.desktopOnly
                            }
                            aria-pressed={key === view}
                            onClick={() => navigate({ view: key }, true)}
                        >
                            {label}
                        </button>
                    ))}
                    <div
                        className={css.viewChooser}
                        onKeyDown={(e) => {
                            if (e.key === "Escape") {
                                setMoreOpen(false);
                                moreButton.current?.focus();
                            }
                        }}
                    >
                        <button
                            ref={moreButton}
                            type="button"
                            aria-expanded={moreOpen}
                            aria-controls="library-more"
                            onClick={() => setMoreOpen((v) => !v)}
                        >
                            {view === "archive"
                                ? "Archive"
                                : view === "albums" ||
                                    view === "diary" ||
                                    view === "want"
                                  ? "More"
                                  : views[view]}{" "}
                            <Icon name="chev-down" size={14} />
                        </button>
                        <div id="library-more" hidden={!moreOpen}>
                            {Object.entries({ ...views, archive: "Archive" })
                                .filter(
                                    ([id]) =>
                                        !["albums", "want", "diary"].includes(
                                            id,
                                        ),
                                )
                                .map(([id, label]) => (
                                    <button
                                        key={id}
                                        aria-pressed={id === view}
                                        onClick={() => {
                                            navigate({ view: id }, true);
                                            moreButton.current?.focus();
                                        }}
                                    >
                                        {label}
                                    </button>
                                ))}
                            <Link href="/settings?tab=imports">
                                Import albums
                            </Link>
                        </div>
                    </div>
                </nav>
            </div>
            {firstDuel && view === "albums" && (
                <div className="flex items-center flex-wrap gap-x-3 mt-3 text-body">
                    <QuickDuel />
                    <span className="text-muted">
                        Your ratings stay the same.
                    </span>
                </div>
            )}
            {view === "favorites" && <ArtistShelf />}
            {view === "diary" ? (
                <History key={album} album={album} />
            ) : view === "stats" ? (
                <Insights items={all} />
            ) : view === "lists" ? (
                <Lists />
            ) : (
                <>
                    {view === "archive" && (
                        <h2 className={css.archTitle}>Archive</h2>
                    )}
                    {view === "collection" && (
                        <>
                            <CollectionSummary items={items} />
                            <div className={css.formats}>
                                {Object.entries(formats).map(([k, label]) => {
                                    const n = items.reduce(
                                        (s, i) => s + (i.copies?.[k] ?? 0),
                                        0,
                                    );
                                    return (
                                        <button
                                            key={k}
                                            aria-pressed={format === k}
                                            onClick={() =>
                                                navigate({
                                                    format:
                                                        k === format ? "" : k,
                                                })
                                            }
                                        >
                                            {label} <strong>{n}</strong>
                                        </button>
                                    );
                                })}
                            </div>
                        </>
                    )}
                    {!items.length ? (
                        <div className={css.empty}>
                            <Glyph name="album" size={35} />
                            <h2>
                                {view === "want"
                                    ? "What’s next?"
                                    : view === "collection"
                                      ? "Start your collection"
                                      : view === "favorites"
                                        ? "No favorite releases yet"
                                        : view === "archive"
                                          ? "Your archive is empty"
                                          : "Start your library"}
                            </h2>
                            <p>
                                {
                                    {
                                        want: "Choose Want to listen on an album page to save it for later.",
                                        favorites:
                                            "Mark an album as a favorite, with or without a rating.",
                                        albums: "Mark a release as listened, rate it or write a review. Dates are optional.",
                                        archive:
                                            "Archived albums keep their ratings and history.",
                                        collection:
                                            "Add vinyl, CDs, cassettes or digital copies from an album page.",
                                    }[view]
                                }
                            </p>
                            {view === "albums" && (
                                <Link
                                    className={css.textLink}
                                    href="/settings?tab=imports"
                                >
                                    Import albums →
                                </Link>
                            )}
                        </div>
                    ) : (
                        <>
                            <div
                                className={css.controls}
                                data-expanded={showFilters}
                            >
                                <label className={css.search}>
                                    <Icon name="search" size={17} />
                                    <input
                                        aria-label="Search library"
                                        type="search"
                                        placeholder="Search this view"
                                        value={filters.query}
                                        onChange={(e) =>
                                            change({ query: e.target.value })
                                        }
                                    />
                                </label>
                                <nav
                                    className={css.statuses}
                                    aria-label="Quick filters"
                                >
                                    {Object.entries(facets)
                                        .filter(
                                            ([id]) =>
                                                id !== "favorite" ||
                                                view !== "favorites",
                                        )
                                        .map(([id, label]) => (
                                            <button
                                                key={id}
                                                aria-pressed={facet === id}
                                                onClick={() =>
                                                    navigate({ filter: id })
                                                }
                                            >
                                                {label}
                                            </button>
                                        ))}
                                </nav>
                                <div className={css.tools}>
                                    <button
                                        className={css.outline}
                                        aria-label={
                                            extras
                                                ? `Filters (${extras})`
                                                : "Filters"
                                        }
                                        aria-expanded={showFilters}
                                        onClick={() =>
                                            setShowFilters(!showFilters)
                                        }
                                    >
                                        <SymbolIcon name="filter" />
                                        <span>Filters</span>
                                        {extras ? `(${extras})` : ""}
                                    </button>
                                    <label className={css.sort}>
                                        <SymbolIcon name="sort" />
                                        <select
                                            aria-label="Sort library"
                                            value={sort}
                                            onChange={(e) => {
                                                navigate({
                                                    sort: e.target.value,
                                                });
                                            }}
                                        >
                                            {Object.entries(sorts).map(
                                                ([id, label]) => (
                                                    <option key={id} value={id}>
                                                        {label}
                                                    </option>
                                                ),
                                            )}
                                        </select>
                                        <Icon name="chev-down" size={13} />
                                    </label>
                                    <div className={css.switcher}>
                                        {["grid", "list"].map((value) => (
                                            <button
                                                key={value}
                                                aria-label={
                                                    value === "list"
                                                        ? "List view"
                                                        : "Grid view"
                                                }
                                                aria-pressed={
                                                    list === (value === "list")
                                                }
                                                onClick={() => {
                                                    setList(value === "list");
                                                    try {
                                                        localStorage.setItem(
                                                            "melolist-library-view",
                                                            value,
                                                        );
                                                    } catch {
                                                        /* The in-memory choice still applies. */
                                                    }
                                                }}
                                            >
                                                <SymbolIcon
                                                    name={
                                                        value === "list"
                                                            ? "list"
                                                            : "grid"
                                                    }
                                                />
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            {showFilters && (
                                <div className={css.filters}>
                                    <select
                                        aria-label="Release type"
                                        value={filters.type}
                                        onChange={(e) =>
                                            change({ type: e.target.value })
                                        }
                                    >
                                        <option value="">All types</option>
                                        {summary.types.map((t) => (
                                            <option value={t} key={t}>
                                                {formatType(t)}
                                            </option>
                                        ))}
                                    </select>
                                    <select
                                        aria-label="Decade"
                                        value={filters.decade}
                                        onChange={(e) =>
                                            change({ decade: e.target.value })
                                        }
                                    >
                                        <option value="">All decades</option>
                                        {summary.decades.map((d) => (
                                            <option key={d}>{d}</option>
                                        ))}
                                    </select>
                                    <select
                                        aria-label="Rating"
                                        value={filters.rating}
                                        onChange={(e) =>
                                            change({ rating: e.target.value })
                                        }
                                    >
                                        <option value="">All ratings</option>
                                        <option value="rated">Rated</option>
                                        <option value="unrated">Unrated</option>
                                        <option value="high">8.0 and up</option>
                                    </select>
                                    {view !== "collection" && (
                                        <label>
                                            <input
                                                type="checkbox"
                                                checked={filters.owned}
                                                onChange={(e) =>
                                                    change({
                                                        owned: e.target.checked,
                                                    })
                                                }
                                            />
                                            Owned only
                                        </label>
                                    )}
                                </div>
                            )}
                            {(filters.query ||
                                extras > 0 ||
                                facet !== "all" ||
                                format) && (
                                <div className={css.results}>
                                    <span role="status">
                                        {visible.length} of {items.length}{" "}
                                        releases
                                        {extras > 0 &&
                                            " · " + activeFilters.join(" · ")}
                                    </span>
                                    <button onClick={clear}>
                                        <Icon name="x" size={14} />
                                        Clear filters
                                    </button>
                                </div>
                            )}
                            {!visible.length ? (
                                <div className={css.empty}>
                                    <Icon name="search" size={26} />
                                    <h2>No matching releases</h2>
                                    <p>
                                        Try a different title, artist or filter.
                                    </p>
                                    {filters.query.trim().length >= 2 && (
                                        <Link
                                            className={css.textLink}
                                            href={{
                                                pathname: "/discover",
                                                query: {
                                                    q: filters.query.trim(),
                                                },
                                            }}
                                        >
                                            Search all music for “
                                            {filters.query.trim()}” →
                                        </Link>
                                    )}
                                </div>
                            ) : (
                                <section
                                    className={list ? css.list : css.grid}
                                    ref={records}
                                    onClickCapture={(e) => {
                                        if (
                                            e.metaKey ||
                                            e.ctrlKey ||
                                            e.shiftKey ||
                                            e.altKey ||
                                            !(e.target instanceof Element)
                                        )
                                            return;
                                        const link =
                                            e.target.closest<HTMLAnchorElement>(
                                                "a[href^='/albums/']",
                                            );
                                        if (!link) return;
                                        const title = link
                                            .closest("article")
                                            ?.querySelector(
                                                "a[href^='/albums/']:not([aria-hidden])",
                                            );
                                        history.replaceState(
                                            {
                                                ...history.state,
                                                libraryReturn: {
                                                    list,
                                                    path: link.pathname,
                                                    top: (
                                                        title ?? link
                                                    ).getBoundingClientRect()
                                                        .top,
                                                },
                                            },
                                            "",
                                        );
                                    }}
                                    aria-label="Saved releases"
                                    aria-busy={saving}
                                >
                                    {list && (
                                        <div className={css.labels}>
                                            <span>Release</span>
                                            <span>Year</span>
                                            <span>Details</span>
                                            <span>Rating</span>
                                            <span>Last listened</span>
                                        </div>
                                    )}
                                    {visible.slice(0, count).map((i) => (
                                        <RecordCard
                                            key={i.id}
                                            item={i}
                                            edit={() => setEditing(i)}
                                        />
                                    ))}
                                </section>
                            )}
                            {visible.length > count && (
                                <button
                                    className={css.load}
                                    onClick={() =>
                                        navigate({
                                            count: String(count + batch),
                                        })
                                    }
                                >
                                    Show more · {visible.length - count}{" "}
                                    remaining
                                </button>
                            )}
                        </>
                    )}
                </>
            )}{" "}
            {editing?.mbid && (
                <AlbumActions
                    title={editing.title}
                    mbid={editing.mbid}
                    item={editing}
                    hasHistory={
                        !!(
                            editing.reviewed ||
                            editing.listened ||
                            editing.plays
                        )
                    }
                    close={() => setEditing(null)}
                    save={async (fields, message) => {
                        await updateLibrary(editing.mbid!, fields);
                        onSave(message);
                    }}
                />
            )}
            {notice && (
                <div className={css.toast} role="status">
                    <Icon name="check" size={16} />
                    {notice}{" "}
                    {notice === "Collection updated" && (
                        <Link href="/library?view=collection">
                            View collection →
                        </Link>
                    )}
                    {notice === "Saved to Want to listen" && (
                        <Link href="/library?view=want">View queue →</Link>
                    )}
                    {notice === "Listen logged" && (
                        <Link href="/library?view=diary">View diary →</Link>
                    )}
                </div>
            )}
        </main>
    );
}

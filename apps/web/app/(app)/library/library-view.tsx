"use client";
import { rowPosition, restoreRow } from "../../_ui/list-position";
import { diaryReturn, openAlbumDiary } from "../../../lib/diary-navigation";
import { ReleaseCredit, ViewSwitch } from "../../_ui/music";
import { Main } from "../../_ui/page";
import { Avatar, CoverArt } from "../../_ui/artwork";
import { RetryNotice, Button, EmptyState, PageTitle } from "../../_ui/controls";
import { Glyph, Icon, StatusGlyph } from "../../_ui/icons";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
    Fragment,
    type MouseEvent,
    useRef,
    useEffect,
    useLayoutEffect,
    useMemo,
    useState,
    useTransition,
} from "react";

import { ListenEditor, ListenSaved, type SavedListen } from "./listen-editor";
import { QuickDuel } from "../rankings/duel";
import { RatingDistribution } from "./rating-distribution";
import { AlbumActions, formats, copiesText } from "./actions";
import { request, updateLibrary } from "../albums/[mbid]/album-client";
import {
    art,
    collection,
    diaryLink,
    hasReviewOrDiaryEntry,
    formatType,
    initial,
    sorts,
    ratingBins,
    ratingInterval,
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
        <ReleaseCredit
            className={css.identity}
            title={item.title}
            artist={item.artist}
            mbid={item.mbid}
            artistMbid={item.artistMbid}
        />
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
                    <Glyph name="more" />
                </button>
            )}
        </article>
    );
}

function History({ album, title }: { album: string; title?: string }) {
    const router = useRouter();
    const section = useRef<HTMLElement>(null);
    const back = useRef<HTMLAnchorElement>(null);
    const [origin] = useState(() =>
        album || typeof window === "undefined"
            ? null
            : diaryReturn(window.history.state),
    );
    const restore = useRef(origin?.point);
    const [edit, setEdit] = useState<{ event: Listen; note: boolean } | null>(
        null,
    );
    const [events, setEvents] = useState<Listen[]>([]);
    const [{ offset, count }, setRange] = useState({
        offset: 0,
        count: Math.max(30, origin?.count ?? 0),
    });
    const [more, setMore] = useState(false);
    const [pending, setPending] = useState(true);
    const [error, setError] = useState(false);
    const [retry, setRetry] = useState(0);
    useLayoutEffect(() => {
        if (album && history.state?.fromDiary) {
            back.current?.focus({ preventScroll: true });
            back.current?.scrollIntoView({ block: "center" });
        }
    }, [album]);
    useLayoutEffect(() => {
        if (pending || error || !restore.current) return;
        restoreRow(section.current, restore.current);
        restore.current = undefined;
    }, [pending, error]);
    useEffect(() => {
        const ctl = new AbortController();
        setPending(true);
        setError(false);
        async function loadHistory() {
            const items: Listen[] = [];
            let hasMore = true;
            // The history API limits each request to 100 entries.
            while (items.length < count && hasMore && !ctl.signal.aborted) {
                const limit = Math.min(100, count - items.length);
                const result = await request<{
                    items: Listen[];
                    hasMore: boolean;
                }>(
                    `users/me/collection/history?limit=${limit}&offset=${offset + items.length}${album ? "&album=" + encodeURIComponent(album) : ""}`,
                    "GET",
                    undefined,
                    ctl.signal,
                );
                if (!result.items.length && result.hasMore)
                    throw new Error("Empty diary page with more entries");
                items.push(...result.items);
                hasMore = result.hasMore;
            }
            if (ctl.signal.aborted) return;
            setEvents((old) => (offset ? [...old, ...items] : items));
            setMore(hasMore);
        }
        void loadHistory()
            .catch(() => {
                if (!ctl.signal.aborted) setError(true);
            })
            .finally(() => {
                if (!ctl.signal.aborted) setPending(false);
            });
        return () => ctl.abort();
    }, [offset, count, retry, album]);
    function compareListens(e: MouseEvent<HTMLAnchorElement>) {
        const point = rowPosition(e);
        if (!point) return;
        e.preventDefault();
        openAlbumDiary(history, e.currentTarget.href, point, events.length);
    }

    const day = (at: string) =>
        new Date(at).toLocaleDateString("en-US", {
            weekday: "long",
            timeZone: "UTC",
            month: "long",
            day: "numeric",
            year: "numeric",
        });
    return (
        <section
            ref={section}
            className={css.history}
            aria-label="Listening history"
        >
            {album && (
                <>
                    <h2 className="ui-panel-title">
                        {title ?? events[0]?.title ?? "Album diary"}
                    </h2>
                    <Link
                        ref={back}
                        href={diaryLink()}
                        className={css.textLink}
                        onNavigate={(e) => {
                            if (!history.state?.fromDiary) return;
                            e.preventDefault();
                            history.back();
                        }}
                    >
                        ← All diary entries
                    </Link>
                </>
            )}
            {events.map((event, i) => (
                <Fragment key={event.id}>
                    {(!i || day(events[i - 1]!.at) !== day(event.at)) &&
                        (album ? (
                            <h3>{day(event.at)}</h3>
                        ) : (
                            <h2>{day(event.at)}</h2>
                        ))}
                    <article>
                        <Sleeve item={event} />
                        <div className="min-w-0">
                            <Identity item={event} />
                            {event.note && (
                                <p className={css.diaryNote}>
                                    <small>Private note</small>
                                    {event.note}
                                </p>
                            )}
                            <div className={css.listenActions}>
                                {!album && event.mbid && (
                                    <Link
                                        id={"listen-" + event.id}
                                        href={diaryLink(event.mbid)}
                                        prefetch={false}
                                        className={css.textLink}
                                        aria-label={
                                            "Album listens for " + event.title
                                        }
                                        onClick={compareListens}
                                    >
                                        Album listens
                                    </Link>
                                )}
                                <button
                                    className={css.textLink}
                                    onClick={() =>
                                        setEdit({ event, note: true })
                                    }
                                    aria-haspopup="dialog"
                                >
                                    {event.note
                                        ? "Edit private note"
                                        : "Add private note"}
                                </button>
                            </div>
                        </div>
                        <Button
                            tone="secondary"
                            aria-haspopup="dialog"
                            aria-label={"Edit listen for " + event.title}
                            onClick={() => setEdit({ event, note: false })}
                        >
                            Edit
                        </Button>
                    </article>
                </Fragment>
            ))}
            {pending ? (
                <p role="status">Loading listens…</p>
            ) : error ? (
                <RetryNotice onRetry={() => setRetry((n) => n + 1)}>
                    Couldn’t load your listening history.
                </RetryNotice>
            ) : more ? (
                <Button
                    tone="secondary"
                    className="ui-more"
                    onClick={() =>
                        setRange({ offset: events.length, count: 30 })
                    }
                >
                    Show earlier listens
                </Button>
            ) : !events.length ? (
                <EmptyState
                    title={
                        album
                            ? "No listens for this album"
                            : "No listens logged yet"
                    }
                    action={
                        album && title ? (
                            <Link
                                className={css.textLink}
                                href={"/albums/" + encodeURIComponent(album)}
                            >
                                Log a listen on the album page →
                            </Link>
                        ) : (
                            <FindMusic />
                        )
                    }
                >
                    Choose “Log a listen” on an album page to add a date.
                </EmptyState>
            ) : null}
            {edit && (
                <ListenEditor
                    entry={edit.event}
                    focusNote={edit.note}
                    close={() => setEdit(null)}
                    saved={(change) => {
                        setEdit(null);
                        if (
                            change.date === undefined &&
                            change.note !== undefined
                        ) {
                            const note = change.note;
                            setEvents((old) =>
                                old.map((event) =>
                                    event.id === edit.event.id
                                        ? { ...event, note }
                                        : event,
                                ),
                            );
                        } else {
                            // Moving or removing a listen can reorder earlier pages.
                            setRange({
                                offset: 0,
                                count: Math.max(30, events.length),
                            });
                            setRetry((n) => n + 1);
                        }
                        router.refresh();
                    }}
                />
            )}
        </section>
    );
}
function FindMusic() {
    return (
        <Button
            className={css.find}
            onClick={() => window.dispatchEvent(new Event("melolist:search"))}
        >
            <Icon name="plus" size={17} />
            Find music
        </Button>
    );
}
const views = {
    albums: "Albums",
    want: "Want to listen",
    favorites: "Favorites",
    diary: "Diary",
    collection: "Collection",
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
    const artists = new Map<
        string,
        { name: string; mbid: string | null; count: number }
    >();
    for (const item of active) {
        const key = item.artistMbid ?? item.artist;
        const artist = artists.get(key) ?? {
            name: item.artist,
            mbid: item.artistMbid,
            count: 0,
        };
        artist.count++;
        artists.set(key, artist);
    }
    return (
        <div className={css.insights}>
            <section>
                <h2>Rating distribution</h2>
                <RatingDistribution
                    linkToLibrary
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
                    .sort((a, b) => b[1].count - a[1].count)
                    .slice(0, 6)
                    .map(([key, { name, mbid, count }]) => (
                        <p key={key}>
                            {mbid ? (
                                <Link
                                    className={css.textLink}
                                    href={"/artists/" + mbid}
                                >
                                    {name}
                                </Link>
                            ) : (
                                name
                            )}
                            <b>{count}</b>
                        </p>
                    ))}
            </section>
            <section>
                <h2>Collection by format</h2>
                <CollectionSummary items={owned} />
                {Object.entries(formats).map(([key, title]) => {
                    const count = owned.reduce(
                        (n, i) => n + (i.copies?.[key] ?? 0),
                        0,
                    );
                    return (
                        <p key={key}>
                            {count ? (
                                <Link
                                    className={css.textLink}
                                    href={
                                        "/library?view=collection&format=" + key
                                    }
                                >
                                    {title}
                                </Link>
                            ) : (
                                title
                            )}
                            <b>{count}</b>
                        </p>
                    );
                })}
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
    const [logged, setLogged] = useState<SavedListen | null>(null);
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
            restoreRow(records.current, saved);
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
                    : /^[0-9]$/.test(filters.rating)
                      ? "Rated " + ratingInterval(Number(filters.rating))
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
        <Main className={"ui-frame " + css.page}>
            <header className={css.hero}>
                <div>
                    <PageTitle actions={<FindMusic />}>Your library</PageTitle>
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
                        <Link href="/settings?tab=imports">Import albums</Link>
                    </div>
                </div>
                {stack.length > 0 && (
                    <div className={css.stack} aria-hidden="true">
                        <div className={"ui-vinyl " + css.vinyl} />
                        {stack.map((item) => (
                            <div key={item.id} className={css.record}>
                                <Cover item={item} />
                            </div>
                        ))}
                    </div>
                )}
            </header>
            <nav
                className={"ui-tabs " + css.heading}
                aria-label="Library views"
            >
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
                <button
                    className={css.desktopOnly}
                    aria-pressed={view === "archive"}
                    onClick={() => navigate({ view: "archive" }, true)}
                >
                    Archive
                </button>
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
                        aria-label="More views"
                        data-active={
                            !["albums", "want", "diary"].includes(view)
                        }
                        type="button"
                        aria-expanded={moreOpen}
                        aria-controls="library-more"
                        onClick={() => setMoreOpen((v) => !v)}
                    >
                        More <Icon name="chev-down" size={14} />
                    </button>
                    <div id="library-more" hidden={!moreOpen}>
                        {Object.entries({ ...views, archive: "Archive" })
                            .filter(
                                ([id]) =>
                                    !["albums", "want", "diary"].includes(id),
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
                        <Link href="/settings?tab=imports">Import albums</Link>
                    </div>
                </div>
            </nav>
            {!["albums", "want", "diary"].includes(view) && (
                <h2 className={css.viewTitle}>
                    {view === "archive" ? "Archive" : views[view]}
                </h2>
            )}
            {view === "favorites" && <ArtistShelf />}
            {view === "diary" ? (
                <History
                    key={album}
                    album={album}
                    title={
                        album
                            ? all.find((item) => item.mbid === album)?.title
                            : undefined
                    }
                />
            ) : view === "stats" ? (
                <Insights items={all} />
            ) : (
                <>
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
                        <EmptyState
                            title={
                                view === "want"
                                    ? "What’s next?"
                                    : view === "collection"
                                      ? "Start your collection"
                                      : view === "favorites"
                                        ? "No favorite releases yet"
                                        : view === "archive"
                                          ? "Your archive is empty"
                                          : "Start your library"
                            }
                            action={
                                view === "albums" && (
                                    <Link
                                        className={css.textLink}
                                        href="/settings?tab=imports"
                                    >
                                        Import albums →
                                    </Link>
                                )
                            }
                        >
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
                        </EmptyState>
                    ) : (
                        <>
                            <div
                                className={css.controls}
                                data-expanded={showFilters}
                            >
                                <label className={css.search}>
                                    <Icon name="search" size={17} />
                                    <input
                                        name="libraryQuery"
                                        aria-label={
                                            "Search library · " +
                                            (view === "archive"
                                                ? "Archive"
                                                : views[view])
                                        }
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
                                    <Button
                                        tone="secondary"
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
                                        <Glyph name="filter" />
                                        <span>Filters</span>
                                        {extras ? `(${extras})` : ""}
                                    </Button>
                                    <label className={css.sort}>
                                        <Glyph name="sort" />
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
                                    <ViewSwitch
                                        list={list}
                                        onChange={(next) => {
                                            setList(next);
                                            try {
                                                localStorage.setItem(
                                                    "melolist-library-view",
                                                    next ? "list" : "grid",
                                                );
                                            } catch {
                                                /* The in-memory choice still applies. */
                                            }
                                        }}
                                    />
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
                                        {Array.from({ length: 10 }, (_, i) => (
                                            <option value={i} key={i}>
                                                {ratingInterval(i)}
                                            </option>
                                        ))}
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
                                <EmptyState
                                    title="No matching releases"
                                    action={
                                        filters.query.trim().length >= 2 && (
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
                                        )
                                    }
                                >
                                    Try a different title, artist or filter.
                                </EmptyState>
                            ) : (
                                <section
                                    className={list ? css.list : css.grid}
                                    ref={records}
                                    onClickCapture={(e) => {
                                        const point = rowPosition(e);
                                        if (point)
                                            history.replaceState(
                                                {
                                                    ...history.state,
                                                    libraryReturn: {
                                                        list,
                                                        ...point,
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
                                <Button
                                    tone="secondary"
                                    className="ui-more"
                                    onClick={() =>
                                        navigate({
                                            count: String(count + batch),
                                        })
                                    }
                                >
                                    Show more · {visible.length - count}{" "}
                                    remaining
                                </Button>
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
                    hasReviewOrDiaryEntry={hasReviewOrDiaryEntry(editing)}
                    close={() => setEditing(null)}
                    save={async (fields, message) => {
                        await updateLibrary(editing.mbid!, fields);
                        const dated = fields.listenedAt && fields.logId;
                        setLogged(
                            dated
                                ? {
                                      id: dated,
                                      mbid: editing.mbid!,
                                      title: editing.title,
                                  }
                                : null,
                        );
                        onSave(dated ? "" : message);
                    }}
                />
            )}
            {firstDuel && view === "albums" && (
                <div className="flex items-center flex-wrap gap-x-3 mt-3 text-body">
                    <QuickDuel />
                    <span className="text-muted">
                        Your ratings stay the same.
                    </span>
                </div>
            )}
            {logged && view !== "diary" && (
                <div className={css.logToast}>
                    <ListenSaved
                        entry={logged}
                        key={logged.id}
                        dismiss={() => setLogged(null)}
                    />
                </div>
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
                </div>
            )}
        </Main>
    );
}

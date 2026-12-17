"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useState, useTransition } from "react";
import { CoverArt, Icon, StatusGlyph } from "../_components/primitives";
import {
    Glyph,
    Modal,
    RatingEditor,
} from "../release-groups/[mbid]/album-primitives";
import {
    STATUSES,
    type LibraryUpdate,
} from "../release-groups/[mbid]/album-data";
import { request, updateLibrary } from "../release-groups/[mbid]/album-client";
import {
    art,
    collection,
    formatType,
    initial,
    sorts,
    stats,
    type Filters,
    type Item,
    type Listen,
    type RecordInfo,
    type Sort,
} from "./library-data";
import css from "./library.module.css";

const statuses = [{ id: "all", label: "All" }, ...STATUSES] as const;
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
                    href={`/release-groups/${item.mbid}`}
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
            href={`/release-groups/${item.mbid}`}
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
    const status = STATUSES.find((s) => s.id === item.status);
    return (
        <article className={css.item}>
            <Sleeve item={item} />
            <Identity item={item} />
            <span className={css.year}>
                {item.released?.slice(0, 4) ?? "—"}
            </span>
            <span className={css.state} data-status={item.status}>
                <StatusGlyph kind={item.status} size={15} />
                {status?.label}
                {item.owned && (
                    <span title="Owned" aria-label="Owned">
                        <Glyph name="album" size={14} />
                    </span>
                )}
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
                    aria-label={`Manage ${item.title}`}
                    onClick={edit}
                >
                    <SymbolIcon name="more" />
                </button>
            )}
        </article>
    );
}

function History() {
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
            `users/me/collection/history?limit=30&offset=${offset}`,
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
    }, [offset, retry]);
    const day = (at: string) =>
        new Date(at).toLocaleDateString("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
        });
    return (
        <section className={css.history} aria-label="Listening history">
            {events.map((event, i) => (
                <Fragment key={event.id}>
                    {(!i || day(events[i - 1]!.at) !== day(event.at)) && (
                        <h2>{day(event.at)}</h2>
                    )}
                    <article>
                        <Sleeve item={event} />
                        <Identity item={event} />
                        <span>
                            <Glyph
                                name={
                                    event.kind === "revisited"
                                        ? "headphones"
                                        : "check"
                                }
                            />
                            {event.kind === "revisited"
                                ? "Logged a listen"
                                : "Marked listened"}
                        </span>
                        <time dateTime={event.at}>
                            {new Date(event.at).toLocaleTimeString([], {
                                hour: "numeric",
                                minute: "2-digit",
                            })}
                        </time>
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
                    <p>
                        Log a listen or mark a release as listened to see it
                        here.
                    </p>
                </div>
            ) : null}
        </section>
    );
}

function Manage({
    item,
    close,
    onSave,
}: {
    item: Item;
    close: () => void;
    onSave: (message: string) => void;
}) {
    const [rating, setRating] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    async function save(fields: LibraryUpdate, message: string) {
        await updateLibrary(item.mbid!, fields);
        onSave(message);
    }
    function commit(fields: LibraryUpdate, message: string) {
        if (busy) return;
        setBusy(true);
        setError(false);
        void save(fields, message).catch(() => {
            setBusy(false);
            setError(true);
        });
    }
    if (rating)
        return (
            <RatingEditor
                title={item.title}
                initial={item.rating}
                save={(value) => save({ rating: value }, "Rating updated")}
                close={close}
            />
        );
    return (
        <Modal label="Manage release" close={close} busy={busy}>
            <div className={css.manage}>
                <div className={css.selected}>
                    <Cover item={item} />
                    <Identity item={item} />
                </div>
                <h3>Library status</h3>
                {STATUSES.map((s) => (
                    <button
                        key={s.id}
                        disabled={busy}
                        aria-pressed={s.id === item.status}
                        onClick={() =>
                            s.id === item.status
                                ? close()
                                : commit(
                                      { status: s.id },
                                      `Moved to ${s.label}`,
                                  )
                        }
                    >
                        <StatusGlyph kind={s.id} size={17} />
                        {s.label}
                        {s.id === item.status && <Icon name="check" />}
                    </button>
                ))}
                <hr />
                <button disabled={busy} onClick={() => setRating(true)}>
                    <Glyph name="star" />
                    Your rating
                    <Score item={item} />
                </button>
                <button
                    disabled={busy}
                    onClick={() =>
                        commit(
                            { owned: !item.owned },
                            item.owned
                                ? "Removed ownership"
                                : "Marked as owned",
                        )
                    }
                    aria-pressed={item.owned}
                >
                    <Glyph name="album" />
                    {item.owned ? "Owned" : "Mark as owned"}
                    {item.owned && <Icon name="check" />}
                </button>
                <button
                    disabled={busy}
                    onClick={() =>
                        commit(
                            {
                                revisited: true,
                                listenedAt: new Date().toISOString(),
                            },
                            "Listen logged",
                        )
                    }
                >
                    <Glyph name="headphones" />
                    Log a listen
                </button>
                {error && <p role="alert">Couldn’t save changes. Try again.</p>}
            </div>
        </Modal>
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
export default function Library({ items }: { items: Item[] }) {
    const router = useRouter();
    const [filters, setFilters] = useState(initial);
    const [showFilters, setShowFilters] = useState(false);
    const [history, setHistory] = useState(false);
    const [list, setList] = useState(false);
    const [sort, setSort] = useState<Sort>("updated");
    const [count, setCount] = useState(batch);
    const [editing, setEditing] = useState<Item | null>(null);
    const [notice, setNotice] = useState("");
    const [saving, startTransition] = useTransition();
    useEffect(() => {
        if (!notice) return;
        const timer = window.setTimeout(() => setNotice(""), 2600);
        return () => window.clearTimeout(timer);
    }, [notice]);
    useEffect(() => {
        try {
            setList(localStorage.getItem("melolist-library-view") === "list");
        } catch {
            /* Storage can be disabled. Keep the grid for this visit. */
        }
    }, []);
    const summary = useMemo(() => stats(items), [items]);
    const stack = useMemo(
        () =>
            items
                .filter((i) => i.cover)
                .slice(0, 3)
                .reverse(),
        [items],
    );
    const visible = useMemo(
        () => collection(items, filters, sort),
        [items, filters, sort],
    );
    const extras = [
        filters.type,
        filters.decade,
        filters.rating,
        filters.owned,
    ].filter(Boolean).length;
    function change(next: Partial<Filters>) {
        setFilters((old) => ({ ...old, ...next }));
        setCount(batch);
    }
    function clear() {
        change(initial);
        setShowFilters(false);
    }
    function onSave(message: string) {
        setEditing(null);
        setNotice(message);
        startTransition(() => router.refresh());
    }
    return (
        <main className={css.page}>
            <header className={css.hero}>
                <div>
                    <h1>Your library</h1>
                    {items.length > 0 && (
                        <div className={css.summary}>
                            <span>
                                {items.length}{" "}
                                {items.length === 1 ? "release" : "releases"}
                            </span>
                            <span>
                                {summary.artists}{" "}
                                {summary.artists === 1 ? "artist" : "artists"}
                            </span>
                            {summary.average !== null && (
                                <span>
                                    <Glyph name="star" filled size={14} />
                                    {summary.average} avg
                                </span>
                            )}
                        </div>
                    )}
                    {items.length > 0 && <FindMusic />}
                </div>
                {stack.length > 0 && (
                    <div className={css.stack} aria-hidden="true">
                        <div className={css.glow}>
                            <Cover item={stack[stack.length - 1]!} />
                        </div>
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
                    <button
                        aria-pressed={!history}
                        onClick={() => setHistory(false)}
                    >
                        Collection
                    </button>
                    <button
                        aria-pressed={history}
                        onClick={() => setHistory(true)}
                    >
                        <Glyph name="clock" />
                        Listening history
                    </button>
                </nav>
                {!history && items.length > 0 && (
                    <label className={css.search}>
                        <Icon name="search" size={17} />
                        <input
                            aria-label="Search library"
                            type="search"
                            placeholder="Search your library"
                            value={filters.query}
                            onChange={(e) => change({ query: e.target.value })}
                        />
                    </label>
                )}
            </div>
            {history ? (
                <History />
            ) : !items.length ? (
                <div className={css.empty}>
                    <Glyph name="album" size={34} />
                    <h2>Save your first release</h2>
                    <p>
                        Find an album, then choose Add to library on its page.
                    </p>
                    <FindMusic />
                </div>
            ) : (
                <>
                    <div className={css.controls}>
                        <nav
                            aria-label="Library status"
                            className={css.statuses}
                        >
                            {statuses.map((s) => (
                                <button
                                    aria-pressed={filters.status === s.id}
                                    key={s.id}
                                    onClick={() => change({ status: s.id })}
                                >
                                    {s.label}
                                    <span>{summary.counts[s.id] ?? 0}</span>
                                </button>
                            ))}
                        </nav>
                        <div className={css.tools}>
                            <button
                                className={css.outline}
                                aria-label={
                                    extras ? `Filters (${extras})` : "Filters"
                                }
                                aria-expanded={showFilters}
                                onClick={() => setShowFilters(!showFilters)}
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
                                        setSort(e.target.value as Sort);
                                        setCount(batch);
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
                            <label>
                                <input
                                    type="checkbox"
                                    checked={filters.owned}
                                    onChange={(e) =>
                                        change({ owned: e.target.checked })
                                    }
                                />
                                Owned only
                            </label>
                        </div>
                    )}
                    {(filters.query ||
                        extras > 0 ||
                        filters.status !== "all") && (
                        <div className={css.results}>
                            <span role="status">
                                {visible.length} of {items.length} releases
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
                            <p>Try a different title, artist or filter.</p>
                        </div>
                    ) : (
                        <section
                            className={list ? css.list : css.grid}
                            aria-label="Saved releases"
                            aria-busy={saving}
                        >
                            {list && (
                                <div className={css.labels}>
                                    <span>Release</span>
                                    <span>Year</span>
                                    <span>Status</span>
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
                            onClick={() => setCount(count + batch)}
                        >
                            Show more · {visible.length - count} remaining
                        </button>
                    )}
                </>
            )}
            {editing && (
                <Manage
                    item={editing}
                    close={() => setEditing(null)}
                    onSave={onSave}
                />
            )}
            {notice && (
                <div className={css.toast} role="status">
                    <Icon name="check" size={16} />
                    {notice}
                </div>
            )}
        </main>
    );
}

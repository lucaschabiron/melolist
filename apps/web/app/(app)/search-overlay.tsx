"use client";
import { trackAction } from "../lib/analytics";
import { pageGroup } from "../lib/vitals";
import { Dialog } from "../_ui/dialog";
import { MusicSearchInput, searchCategories } from "../_ui/music-search";
import { CoverArt } from "../_ui/artwork";
import { Icon } from "../_ui/icons";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
    type KeyboardEvent,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import { apiBaseUrl } from "../../lib/config";
import { discoverHref } from "../../lib/catalog-links";
import { TrackMatches } from "./_components/track-matches";

import {
    arrange,
    fromLibrary,
    scopes,
    searchTerms,
    type Catalog,
    type Kind,
    type LibraryPreview,
    type People,
    type Result,
    type Scope,
} from "./search-data";
import css from "./search-overlay.module.css";

// Keep catalogue and account lookups independent. A slow external music
// lookup must never hold up a profile match or overwrite a later query.
function useLookup<T>(path: string, delay = 180) {
    const [response, setResponse] = useState<{
        path: string;
        data?: T;
        error?: string;
    }>();
    const [attempt, retry] = useState(0);
    useEffect(() => {
        if (!path) return;
        const controller = new AbortController();
        const timer = window.setTimeout(async () => {
            try {
                const r = await fetch(new URL(path, apiBaseUrl), {
                    credentials: "include",
                    cache: "no-store",
                    signal: AbortSignal.any([
                        controller.signal,
                        AbortSignal.timeout(10000),
                    ]),
                });
                if (!r.ok) throw new Error(String(r.status));
                const data = (await r.json()) as T;
                if (!controller.signal.aborted) setResponse({ path, data });
            } catch (error) {
                if (!controller.signal.aborted)
                    setResponse({
                        path,
                        error:
                            error instanceof Error && error.message === "401"
                                ? "Sign in again to search."
                                : "Couldn’t load results.",
                    });
            }
        }, delay);
        return () => {
            controller.abort();
            window.clearTimeout(timer);
        };
    }, [path, delay, attempt]);
    const current = path && response?.path === path ? response : undefined;
    return {
        data: current?.data,
        pending: !!path && !current,
        error: current?.error,
        retry: () => {
            setResponse(undefined);
            retry((n) => n + 1);
        },
    };
}

function Picture({ item, large = false }: { item: Result; large?: boolean }) {
    return (
        <CoverArt
            alt=""
            portrait={item.kind === "artists" || item.kind === "users"}
            src={item.image}
            title={item.title}
            seed={item.href}
            size={large ? 72 : 44}
        />
    );
}

type Select = (item: Result) => void;
function Row({
    item,
    top = false,
    query,
    close,
    open,
}: {
    item: Result;
    top?: boolean;
    query?: string;
    close?: () => void;
    open: Select;
}) {
    return (
        <>
            <Link
                href={item.href}
                prefetch={false}
                onClick={() => open(item)}
                className={top ? css.row + " ui-top-result" : css.row}
                data-top={top}
                data-kind={item.kind}
            >
                <span className={css.thumb} aria-hidden="true">
                    <Picture item={item} large={top} />
                </span>
                <span className={css.copy}>
                    {top && (
                        <span className={css.best}>
                            Top result · {item.label}
                        </span>
                    )}
                    <strong title={item.title}>{item.title}</strong>
                    <span className={css.sub}>{item.subtitle}</span>
                </span>
                {!top &&
                    (item.kind === "releases" || item.kind === "songs") && (
                        <span className={css.type}>{item.label}</span>
                    )}
                <span className={css.arrow}>
                    <Icon name="chev-right" size={16} />
                </span>
            </Link>
            {query && (
                <TrackMatches
                    tracks={item.matches}
                    query={query}
                    close={close}
                />
            )}
        </>
    );
}

const prompts: Record<Kind, string> = {
    artists: "Search by name or alias",
    songs: "Try a track title or artist",
    releases: "Try a title with the artist’s name",
    users: "Find a public profile by @username",
};
function Start({
    handle,
    scope,
    recent,
    open,
    clear,
    select,
}: {
    handle?: string | null;
    scope: Scope;
    recent: Result[];
    open: Select;
    clear: () => void;
    select: (scope: Scope) => void;
}) {
    const library = useLookup<LibraryPreview>(
        handle && scope === "all"
            ? `users/${encodeURIComponent(handle)}/library?limit=5`
            : "",
        0,
    );
    const picks = fromLibrary(library.data);
    const rows = recent.filter(
        (item) => scope === "all" || scope === item.kind,
    );
    return (
        <>
            {rows.length > 0 && (
                <section>
                    <div className={css.section}>
                        <h2>Recently opened</h2>
                        <button onClick={clear}>Clear recent</button>
                    </div>
                    {rows.map((item) => (
                        <Row key={item.href} item={item} open={open} />
                    ))}
                </section>
            )}
            {picks.length > 0 && (
                <section>
                    <div className={css.section}>
                        <h2>From your library</h2>
                    </div>
                    <div className={css.shelf}>
                        {picks.map((item) => (
                            <Link
                                key={item.href}
                                prefetch={false}
                                href={item.href}
                                onClick={() => open(item)}
                            >
                                <CoverArt
                                    alt=""
                                    className={css.art}
                                    src={item.image}
                                    title={item.title}
                                    seed={item.href}
                                />
                                <strong>{item.title}</strong>
                                <span>{item.subtitle}</span>
                            </Link>
                        ))}
                    </div>
                </section>
            )}
            {!rows.length &&
                !picks.length &&
                !library.pending &&
                (scope === "all" ? (
                    <div className={css.guide}>
                        {(["artists", "releases", "users"] as const).map(
                            (kind) => (
                                <button key={kind} onClick={() => select(kind)}>
                                    <Icon
                                        name={
                                            kind === "users"
                                                ? "user"
                                                : kind === "artists"
                                                  ? "search"
                                                  : "disc"
                                        }
                                        size={21}
                                    />
                                    <span>
                                        <strong>{scopes[kind]}</strong>
                                        {prompts[kind]}
                                    </span>
                                    <Icon name="chev-right" size={16} />
                                </button>
                            ),
                        )}
                    </div>
                ) : (
                    <div className={css.empty}>
                        <Icon
                            name={scope === "users" ? "user" : "search"}
                            size={26}
                        />
                        <h2>{prompts[scope]}</h2>
                        {scope === "users" && (
                            <p>
                                Enter at least two characters. You can leave out
                                the @.
                            </p>
                        )}
                    </div>
                ))}
            {library.pending && !rows.length && (
                <div className={css.skeleton} aria-label="Loading library" />
            )}
        </>
    );
}

function SearchDialog({
    initialScope,
    initialQuery,
    handle,
    recent,
    open,
    clear,
    close,
}: {
    initialScope: Scope;
    initialQuery: string;
    handle?: string | null;
    recent: Result[];
    open: Select;
    clear: () => void;
    close: () => void;
}) {
    const edited = useRef(false);
    const input = useRef<HTMLInputElement>(null);
    const body = useRef<HTMLDivElement>(null);
    const [query, setQuery] = useState(initialQuery);
    const [filter, setFilter] = useState<Scope>(initialScope);
    const { term, music, user, scope } = searchTerms(query, filter);
    const discoverFilter = searchCategories.find(
        (category) => category.scope === scope,
    )?.filter;
    const catalog = useLookup<Catalog>(
        music ? "catalog/search?q=" + encodeURIComponent(music) : "",
    );
    const people = useLookup<People>(
        user ? "users/search/handles?q=" + encodeURIComponent(user) : "",
    );
    const { top, sections, mixed } = arrange(
        term,
        scope,
        catalog.data,
        people.data,
    );
    const pending = catalog.pending || people.pending;
    const hasResults = !!top || sections.some((s) => s.results.length);
    const errors = [
        { name: "Music", ...catalog },
        { name: "Listeners", ...people },
    ].filter((r) => r.error);
    const ready = !!(music || user);
    const count =
        (mixed?.length ?? 0) +
        sections.reduce((n, s) => n + s.results.length, top ? 1 : 0);

    useLayoutEffect(() => {
        body.current?.scrollTo(0, 0);
    }, [scope, term]);

    // Quick search has no submit button. Wait for settled results, or
    // count the search immediately when a result is picked with Enter.
    const incomplete = errors.length > 0;
    useEffect(() => {
        if (!ready || pending || incomplete || !edited.current) return;
        const timer = window.setTimeout(() => {
            if (!edited.current) return;
            edited.current = false;
            trackAction("search-submitted", { source: "quick" });
            if (!hasResults) trackAction("search-empty", { source: "quick" });
        }, 600);
        return () => window.clearTimeout(timer);
    }, [term, scope, ready, pending, incomplete, hasResults]);

    function select(next: Scope) {
        if (query.trim().startsWith("@") && next !== "users") setQuery("");
        setFilter(next);
        input.current?.focus();
    }
    function keyDown(e: KeyboardEvent<HTMLDialogElement>) {
        if (e.nativeEvent.isComposing || e.altKey || e.metaKey || e.ctrlKey)
            return;
        if (e.key === "Escape") {
            e.preventDefault();
            close();
            return;
        }
        if (e.key === "Tab") {
            const controls = e.currentTarget.querySelectorAll<HTMLElement>(
                "input,button:not(:disabled),a[href]",
            );
            if (e.shiftKey && e.target === controls[0]) {
                e.preventDefault();
                controls[controls.length - 1]?.focus();
            } else if (
                !e.shiftKey &&
                e.target === controls[controls.length - 1]
            ) {
                e.preventDefault();
                controls[0]?.focus();
            }
            return;
        }
        const links = Array.from(
            e.currentTarget.querySelectorAll<HTMLAnchorElement>("a[href]"),
        );
        if (!links.length) return;
        const index = links.indexOf(
            document.activeElement as HTMLAnchorElement,
        );
        if (e.key === "Enter" && e.target === input.current && ready) {
            e.preventDefault();
            if (hasResults) links[0]?.click();
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const next =
                index < 0 && e.key === "ArrowUp"
                    ? links.length - 1
                    : index + (e.key === "ArrowDown" ? 1 : -1);
            const el = links[next] ?? input.current;
            el?.focus({ preventScroll: true });
            el?.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
    }

    return (
        <Dialog
            data-search=""
            close={close}
            className={css.dialog}
            label="Search MeloList"
            onKeyDown={keyDown}
            onClickCapture={(event) => {
                if (
                    !query.trim() ||
                    !(event.target instanceof Element) ||
                    event.button ||
                    event.ctrlKey ||
                    event.metaKey ||
                    event.shiftKey ||
                    event.altKey
                )
                    return;
                const link = event.target.closest<HTMLAnchorElement>("a[href]");
                if (!link) return;
                const target = pageGroup(link.pathname);
                if (
                    target === "track" ||
                    target === "artist" ||
                    target === "album" ||
                    target === "profile"
                ) {
                    if (edited.current) {
                        edited.current = false;
                        trackAction("search-submitted", { source: "quick" });
                    }
                    trackAction("search-selected", { source: "quick", target });
                }
                history.replaceState(
                    {
                        ...history.state,
                        quickSearch: {
                            handle,
                            query,
                            scope,
                            page: location.href,
                        },
                    },
                    "",
                );
            }}
        >
            <div className={css.panel}>
                <div className={css.bar}>
                    <Icon name="search" size={23} />
                    <MusicSearchInput
                        ref={input}
                        data-initial-focus
                        aria-describedby="search-keys"
                        value={query}
                        onChange={(e) => {
                            edited.current = true;
                            setQuery(e.target.value);
                        }}
                    />
                    {query && (
                        <button
                            className={css.clear}
                            aria-label="Clear search"
                            onClick={() => {
                                setQuery("");
                                input.current?.focus();
                            }}
                        >
                            <Icon name="x" size={15} />
                        </button>
                    )}
                    <button
                        className={css.close}
                        aria-label="Cancel search · Esc"
                        aria-keyshortcuts="Escape"
                        onClick={close}
                    >
                        <span>Esc</span>
                        <span>Cancel</span>
                    </button>
                </div>
                <nav
                    aria-label="Search categories"
                    className={"ui-tabs ui-search-tabs " + css.tabs}
                >
                    {searchCategories.map(({ scope: id, label }) => (
                        <button
                            key={id}
                            aria-pressed={scope === id}
                            onClick={() => select(id)}
                        >
                            {label}
                        </button>
                    ))}
                </nav>
                <span className="sr-only" role="status">
                    {errors.length
                        ? "Search incomplete. " +
                          errors.map((e) => e.name + ": " + e.error).join(" ")
                        : pending
                          ? "Searching"
                          : ready
                            ? count + " results"
                            : ""}
                </span>
                <span className="sr-only" id="search-keys">
                    Enter opens the first result. Use the up and down arrow keys
                    to navigate.
                </span>
                <div className={css.body} ref={body}>
                    {ready && hasResults && (
                        <p className={css.keys} aria-hidden="true">
                            Enter opens the first result
                        </p>
                    )}
                    {!query.trim() ? (
                        <Start
                            scope={scope}
                            handle={handle}
                            recent={recent}
                            open={open}
                            clear={clear}
                            select={select}
                        />
                    ) : !ready ? (
                        <div className={css.empty}>
                            <Icon
                                name={scope === "users" ? "user" : "search"}
                                size={25}
                            />
                            <h2>
                                {term.length < 2
                                    ? "Type at least two characters"
                                    : "Check the username"}
                            </h2>
                            {scope === "users" && (
                                <p>
                                    Use letters, numbers, underscores or dots.
                                </p>
                            )}
                        </div>
                    ) : (
                        <>
                            {catalog.data?.suggestion &&
                                hasResults &&
                                top?.kind !== "users" && (
                                    <p className={css.loading} role="status">
                                        Showing results for{" "}
                                        <strong>
                                            {catalog.data.suggestion}
                                        </strong>
                                    </p>
                                )}
                            {top && (
                                <Row
                                    key={top.href}
                                    item={top}
                                    query={catalog.data?.suggestion ?? music}
                                    close={close}
                                    open={open}
                                    top
                                />
                            )}
                            {mixed?.map((item) => (
                                <Row
                                    key={item.href}
                                    item={item}
                                    query={catalog.data?.suggestion ?? music}
                                    close={close}
                                    open={open}
                                />
                            ))}
                            {sections.map(
                                ({ kind, results }) =>
                                    results.length > 0 && (
                                        <section key={kind}>
                                            <div className={css.section}>
                                                <h2>{scopes[kind]}</h2>
                                                {scope === "all" &&
                                                    results.length > 3 && (
                                                        <button
                                                            aria-label={`View all ${scopes[kind]}`}
                                                            onClick={() =>
                                                                select(kind)
                                                            }
                                                        >
                                                            View all{" "}
                                                            <Icon
                                                                name="chev-right"
                                                                size={13}
                                                            />
                                                        </button>
                                                    )}
                                            </div>
                                            {(scope === "all"
                                                ? results.slice(0, 3)
                                                : results
                                            ).map((item) => (
                                                <Row
                                                    key={item.href}
                                                    item={item}
                                                    open={open}
                                                />
                                            ))}
                                        </section>
                                    ),
                            )}
                            {music && (
                                <Link
                                    className={css.discover}
                                    prefetch={false}
                                    onClick={close}
                                    href={discoverHref(music, discoverFilter)}
                                >
                                    View results in Discover →
                                </Link>
                            )}
                            {pending &&
                                (hasResults ? (
                                    <p className={css.loading}>
                                        Searching{" "}
                                        {catalog.pending ? "music" : "users"}…
                                    </p>
                                ) : (
                                    <div
                                        className={css.skeleton}
                                        aria-label="Searching"
                                    />
                                ))}
                            {errors.map((r) => (
                                <div
                                    role="alert"
                                    key={r.name}
                                    className={css.error}
                                >
                                    <span>
                                        {r.name} · {r.error}
                                    </span>
                                    <button onClick={r.retry}>Try again</button>
                                </div>
                            ))}
                            {!pending && !hasResults && !errors.length && (
                                <div className={css.empty}>
                                    <Icon name="search" size={26} />
                                    <h2>
                                        No{" "}
                                        {scope === "all"
                                            ? "matches"
                                            : scopes[scope].toLowerCase()}{" "}
                                        for “{query.trim()}”
                                    </h2>
                                    <p>
                                        {scope === "users"
                                            ? "Check the username. Only public profiles appear here."
                                            : "Try a shorter name or check the spelling."}
                                    </p>
                                    {scope !== "all" &&
                                        !query.trim().startsWith("@") && (
                                            <button
                                                onClick={() => select("all")}
                                            >
                                                Search all
                                            </button>
                                        )}
                                </div>
                            )}
                        </>
                    )}
                </div>
                <div className={css.footer}>
                    <span>
                        <kbd>↑</kbd>
                        <kbd>↓</kbd> Navigate
                    </span>
                    <span>
                        <kbd>↵</kbd> Open result
                    </span>
                    <span>
                        <kbd>@</kbd> Find listeners
                    </span>
                </div>
            </div>
        </Dialog>
    );
}

export function SearchOverlay({ handle }: { handle?: string | null }) {
    const pathname = usePathname();
    const [initialScope, setInitialScope] = useState<Scope>("all");
    const [isOpen, setIsOpen] = useState(false);
    const [initialQuery, setInitialQuery] = useState("");
    const [shortcut, setShortcut] = useState("Ctrl K");
    const [recent, setRecent] = useState<Result[]>([]);
    const close = () => {
        setIsOpen(false);
        setInitialQuery("");
    };
    useEffect(() => {
        const { quickSearch } = history.state ?? {};
        if (
            quickSearch &&
            quickSearch.page === location.href &&
            quickSearch.handle === handle
        ) {
            // The public header remounts when the session resolves. Only
            // consume the return point if this header is still on screen.
            const frame = requestAnimationFrame(() => {
                if (location.href !== quickSearch.page) return;
                const state = { ...history.state };
                delete state.quickSearch;
                history.replaceState(state, "");
                setInitialScope(quickSearch.scope);
                setInitialQuery(quickSearch.query);
                setIsOpen(true);
            });
            return () => cancelAnimationFrame(frame);
        } else {
            setIsOpen(false);
            setInitialQuery("");
        }
    }, [pathname, handle]);
    useEffect(() => {
        setRecent([]);
    }, [handle]);
    useEffect(() => {
        if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut("⌘ K");
        const keyDown = (e: globalThis.KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                if (
                    !e.repeat &&
                    !document.querySelector("dialog[open]:not([data-search])")
                ) {
                    setInitialScope("all");
                    setInitialQuery("");
                    setIsOpen((v) => !v);
                }
            }
        };
        const open = (event: Event) => {
            setInitialScope(
                event instanceof CustomEvent && event.detail === "users"
                    ? "users"
                    : "all",
            );
            setIsOpen(true);
        };
        window.addEventListener("keydown", keyDown);
        window.addEventListener("melolist:search", open);
        return () => {
            window.removeEventListener("keydown", keyDown);
            window.removeEventListener("melolist:search", open);
        };
    }, []);
    return (
        <>
            <button
                type="button"
                className={css.trigger}
                aria-label={"Open search · " + shortcut}
                title="Search (⌘ K or Ctrl K)"
                aria-keyshortcuts="Meta+k Control+k"
                aria-haspopup="dialog"
                aria-expanded={isOpen}
                onClick={() => {
                    setInitialScope("all");
                    setIsOpen(true);
                }}
            >
                <Icon name="search" size={17} />
                <span>Search</span>
                <kbd>{shortcut}</kbd>
            </button>
            {isOpen && (
                <SearchDialog
                    initialScope={initialScope}
                    initialQuery={initialQuery}
                    handle={handle}
                    recent={recent}
                    close={close}
                    clear={() => setRecent([])}
                    open={(item) => {
                        if (item.kind !== "users")
                            setRecent((old) =>
                                [
                                    item,
                                    ...old.filter((i) => i.href !== item.href),
                                ].slice(0, 4),
                            );
                        close();
                    }}
                />
            )}
        </>
    );
}

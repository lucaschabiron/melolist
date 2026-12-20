"use client";
import { Main } from "../_ui/page";
import { Avatar, CoverArt } from "../_ui/artwork";
import { Button, EmptyState, PageTitle } from "../_ui/controls";
import { Icon } from "../_ui/icons";

import type { HomeFeed, HomeDiscovery } from "@melolist/api";
import Link from "next/link";
import {
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    useCallback,
} from "react";
import { useRouter } from "next/navigation";
import type { myLibrary } from "./my-library";

import {
    addToQueue,
    getAlbum,
    request,
    updateLibrary,
} from "./albums/[mbid]/album-client";
import { ListenSaved, type SavedListen } from "./library/listen-editor";
import { AlbumActions } from "./library/actions";
import { Listen } from "../streaming/listen";
import css from "./home.module.css";
import { Interactions } from "./interactions";

type Dashboard = Awaited<
    ReturnType<Awaited<ReturnType<typeof myLibrary>>["dashboard"]>
>;
type Entry = HomeFeed["items"][number];
type Scope = HomeFeed["scope"];
const albumLink = (id: string) => "/albums/" + id;
const profileLink = (handle: string) =>
    "/profile/" + encodeURIComponent(handle);
function search(users = false) {
    window.dispatchEvent(
        new CustomEvent("melolist:search", { detail: users ? "users" : "all" }),
    );
}
function art(item: { image: string | null; mbid: string }) {
    if (!item.image) return null;
    return item.image.replace(
        /^(https:\/\/coverartarchive\.org\/release-group\/[a-f0-9-]+\/front)$/i,
        "$1-500",
    );
}

function NextListen({
    handle,
    dashboard,
}: {
    handle: string;
    dashboard: Dashboard;
}) {
    const router = useRouter();
    const { summary, listening } = dashboard;
    const first =
        !summary.libraryItems &&
        !summary.owned &&
        !summary.tracksRated &&
        !listening.length;
    const [last, setLast] = useState<Pick<
        Dashboard["listening"][number]["releaseGroup"],
        "mbid" | "title" | "primaryArtistCredit" | "coverArtUrl"
    > | null>(null);
    const [index, setIndex] = useState(0);
    const [action, setAction] = useState<"listen" | "rate" | null>(null);
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState("");
    const [logged, setLogged] = useState<SavedListen | null>(null);
    useEffect(() => {
        if (!first) return;
        const controller = new AbortController();
        try {
            const id = sessionStorage.getItem("melolist.lastAlbum." + handle);
            if (id)
                void getAlbum(id, null, controller.signal)
                    .then((result) => {
                        const record = result?.releaseGroup;
                        if (record && !controller.signal.aborted)
                            setLast({ ...record, mbid: id });
                    })
                    .catch(() => {
                        /* The search form is the fallback. */
                    });
        } catch {
            /* Optional visit context. */
        }
        return () => controller.abort();
    }, [first, handle]);
    const queued = listening.length
        ? listening[index % listening.length]
        : undefined;
    const record = first ? last : queued?.releaseGroup;
    const id = record?.mbid;
    async function queue(id: string) {
        setSaving(true);
        try {
            const r = await addToQueue(id);
            setNotice(
                r.added
                    ? "Saved to Want to listen."
                    : "Already in your library.",
            );
            router.refresh();
        } catch {
            setNotice("Couldn’t save this album. Try again.");
        } finally {
            setSaving(false);
        }
    }
    return (
        <section className={css.start} aria-label="Your next listen">
            {record && id ? (
                <div>
                    <Link href={albumLink(id)} className={css.chosen}>
                        <CoverArt
                            src={record.coverArtUrl}
                            title={record.title}
                            alt=""
                            seed={id}
                            priority
                            className={css.cover}
                        />
                        <div>
                            <p>
                                {first ? "Recently viewed" : "Want to listen"}
                            </p>
                            <h2 className="index-title">{record.title}</h2>
                            <span className="editorial">
                                {record.primaryArtistCredit}
                            </span>
                        </div>
                    </Link>
                    <div className={css.pickActions}>
                        <Button
                            disabled={saving}
                            onClick={() => setAction("listen")}
                        >
                            Log a listen
                        </Button>
                        {first && (
                            <>
                                <button
                                    onClick={() => setAction("rate")}
                                    disabled={saving}
                                >
                                    Rate album
                                </button>
                                <button
                                    onClick={() => queue(id)}
                                    disabled={saving}
                                >
                                    Want to listen
                                </button>
                            </>
                        )}
                        <Listen
                            kind="album"
                            id={id}
                            title={record.title}
                            artist={record.primaryArtistCredit}
                        />
                        <button
                            className={css.another}
                            onClick={() => {
                                setNotice("");
                                if (listening.length > 1)
                                    setIndex((i) => i + 1);
                                else search();
                            }}
                        >
                            {listening.length > 1
                                ? "Pick another"
                                : "Find music"}
                        </button>
                    </div>
                    {action && (
                        <AlbumActions
                            initial={action}
                            title={record.title}
                            mbid={id}
                            item={queued ?? null}
                            close={() => setAction(null)}
                            save={async (fields, message) => {
                                await updateLibrary(id, fields);
                                if (fields.listenedAt && fields.logId) {
                                    setNotice("");
                                    setLogged({
                                        id: fields.logId,
                                        mbid: id,
                                        title: record.title,
                                    });
                                } else {
                                    setLogged(null);
                                    setNotice(message + " · " + record.title);
                                }
                                router.refresh();
                            }}
                        />
                    )}
                </div>
            ) : (
                <>
                    <form action="/discover" role="search">
                        <input
                            type="search"
                            className="ui-field"
                            name="q"
                            aria-label="Search for an album or artist"
                            placeholder="Search for an album or artist"
                            minLength={2}
                            maxLength={100}
                            required
                        />
                        <Button type="submit">Find music</Button>
                    </form>
                </>
            )}
            {first && (
                <p>
                    Already keep a list?{" "}
                    <Link href="/settings?tab=imports">Import albums</Link>
                </p>
            )}
            {logged && (
                <ListenSaved
                    key={logged.id}
                    entry={logged}
                    dismiss={() => setLogged(null)}
                />
            )}
            {notice && <p role="status">{notice}</p>}
        </section>
    );
}

type Suggestion = HomeDiscovery["picks"][number];

function explainPick(item: Suggestion) {
    switch (item.reason) {
        case "artist":
            return "Artist you like";
        case "listeners":
            return "Liked by similar listeners";
        case "genre":
            return "More " + item.genre;
        case "recent":
            return "New release";
        case "explore":
            return "Catalog pick";
    }
}
function feedback(item: Suggestion, action: "open" | "hide" | "undo") {
    return request(
        "users/me/discover/" + item.mbid,
        "PUT",
        action === "undo" ? { action } : { action, reason: item.reason },
    );
}

function Shelf({
    discovery,
    handle,
    explore,
    setExplore,
}: {
    discovery: HomeDiscovery;
    handle: string;
    explore: boolean;
    setExplore: (visible: boolean) => void;
}) {
    const { charts } = discovery;
    const [hidden, setHidden] = useState<string[]>([]);
    const [undo, setUndo] = useState<Suggestion[]>([]);
    const [pending, setPending] = useState(false);
    const picks = discovery.picks.filter((p) => !hidden.includes(p.mbid));
    const last = undo.at(-1);
    const [showPopular, setPopular] = useState(!picks.length);
    const popular = !!charts.length && (showPopular || !picks.length);
    const [saved, setSaved] = useState<Record<string, string>>({});
    const [notice, setNotice] = useState("");
    const [page, setPage] = useState(0);
    useEffect(() => {
        if (!notice) return;
        const timer = window.setTimeout(() => setNotice(""), 6000);
        return () => window.clearTimeout(timer);
    }, [notice]);
    useEffect(() => {
        if (!last || pending) return;
        const timer = window.setTimeout(() => setUndo([]), 12000);
        return () => window.clearTimeout(timer);
    }, [last, pending]);
    const router = useRouter();
    async function changePick(item: Suggestion, restore = false) {
        if (pending) return;
        setPending(true);
        setNotice("");
        try {
            await feedback(item, restore ? "undo" : "hide");
            setHidden((old) =>
                restore
                    ? old.filter((id) => id !== item.mbid)
                    : [...old, item.mbid],
            );
            setUndo((old) => (restore ? old.slice(0, -1) : [...old, item]));
            router.refresh();
        } catch {
            setNotice(
                restore
                    ? "Couldn’t restore this pick. Try again."
                    : "Couldn’t hide this pick. Try again.",
            );
        } finally {
            setPending(false);
        }
    }
    const records = popular ? charts : picks;
    const start = Math.min(
        page * 4,
        Math.max(0, Math.floor((records.length - 1) / 4) * 4),
    );
    const rail = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const { shelfReturn, ...state } = history.state ?? {};
        if (shelfReturn?.handle !== handle) return;
        history.replaceState(state, "");
        const records = shelfReturn.popular
            ? discovery.charts
            : discovery.picks;
        const index = records.findIndex((item) => item.mbid === shelfReturn.id);
        setExplore(shelfReturn.explore);
        setPopular(shelfReturn.popular);
        setPage(index === -1 ? shelfReturn.page : Math.floor(index / 4));
        requestAnimationFrame(() => {
            const links = Array.from(rail.current?.querySelectorAll("a") ?? []);
            const target =
                links.find(
                    (link) =>
                        link.getAttribute("href") === albumLink(shelfReturn.id),
                ) ?? links[0];
            target?.focus({ preventScroll: true });
            target?.scrollIntoView({ block: "nearest" });
        });
    }, [handle, discovery, setExplore]);
    async function save(item: Suggestion) {
        setNotice("");
        setSaved((old) => ({ ...old, [item.mbid]: "Saving" }));
        try {
            const r = await addToQueue(item.mbid);
            if (r.added) void feedback(item, "open").catch(() => {});
            setSaved((old) => ({ ...old, [item.mbid]: "Saved" }));
            setNotice(
                r.added
                    ? item.title + " saved to Want to listen."
                    : item.title + " is already in your library.",
            );
            router.refresh();
        } catch {
            setSaved((old) => ({ ...old, [item.mbid]: "" }));
            setNotice("Couldn’t save " + item.title + ". Try again.");
        }
    }
    if (!records.length && !last && !notice) return null;
    return (
        <section className={css.discovery} aria-label="Album recommendations">
            <div className={css.heading}>
                <div className={css.shelfTabs}>
                    {!!picks.length && (
                        <button
                            aria-pressed={!popular}
                            onClick={() => {
                                setPopular(false);
                                setPage(0);
                            }}
                        >
                            For you
                        </button>
                    )}
                    {!!charts.length && (
                        <button
                            aria-pressed={popular}
                            onClick={() => {
                                setPopular(true);
                                setPage(0);
                            }}
                        >
                            Popular
                        </button>
                    )}
                </div>
                <div className={css.controls}>
                    {records.length > 4 && (
                        <>
                            <button
                                aria-label="Previous albums"
                                onClick={() => setPage(start / 4 - 1)}
                                disabled={!start}
                            >
                                <Icon name="chev-left" />
                            </button>
                            <button
                                aria-label="Next albums"
                                onClick={() => setPage(start / 4 + 1)}
                                disabled={start + 4 >= records.length}
                            >
                                <Icon name="chev-right" />
                            </button>
                        </>
                    )}
                </div>
            </div>
            <p className={css.hint}>
                {popular
                    ? "Most listeners over the last 30 days · Public profiles"
                    : picks.some(
                            (p) =>
                                p.reason === "artist" ||
                                p.reason === "genre" ||
                                p.reason === "listeners",
                        )
                      ? "Based on your listening and favorites."
                      : "Rate albums or add favorites to tune your picks."}
            </p>
            <div ref={rail} aria-live="polite" className={css.rail}>
                {records.slice(start, start + 4).map((item, i) => (
                    <div key={item.mbid} className={css.tile}>
                        <Link
                            prefetch={false}
                            href={albumLink(item.mbid)}
                            onNavigate={() => {
                                history.replaceState(
                                    {
                                        ...history.state,
                                        shelfReturn: {
                                            handle,
                                            explore,
                                            popular,
                                            page,
                                            id: item.mbid,
                                        },
                                    },
                                    "",
                                );
                            }}
                            onClick={() => {
                                if ("reason" in item)
                                    void feedback(item, "open").catch(() => {});
                            }}
                        >
                            <div className={css.art}>
                                <CoverArt
                                    alt=""
                                    src={art(item)}
                                    seed={item.mbid}
                                    title={item.title}
                                    className="w-full h-full"
                                />
                            </div>
                            <div className={css.caption}>
                                {popular && <b>{start + i + 1}</b>}
                                <div className={css.copy}>
                                    <strong title={item.title}>
                                        {item.title}
                                    </strong>
                                    <small>
                                        {item.artist}
                                        {item.year && " · " + item.year}
                                    </small>
                                    {"reason" in item && (
                                        <small
                                            className={css.why}
                                            title={explainPick(item)}
                                        >
                                            {explainPick(item)}
                                        </small>
                                    )}
                                </div>
                            </div>
                        </Link>
                        {"reason" in item && (
                            <>
                                <button
                                    className={css.skipPick}
                                    disabled={pending || !!saved[item.mbid]}
                                    aria-label={
                                        "Not interested in " +
                                        item.title +
                                        " by " +
                                        item.artist
                                    }
                                    onClick={() => changePick(item)}
                                >
                                    Not interested
                                </button>
                                <button
                                    className={css.save}
                                    disabled={!!saved[item.mbid]}
                                    aria-label={
                                        (saved[item.mbid] || "Want to listen") +
                                        " · " +
                                        item.title
                                    }
                                    title="Want to listen"
                                    onClick={() => save(item)}
                                >
                                    <Icon
                                        name={
                                            saved[item.mbid] === "Saved"
                                                ? "check"
                                                : saved[item.mbid]
                                                  ? "rotate"
                                                  : "plus"
                                        }
                                        size={17}
                                        stroke={2}
                                    />
                                </button>
                            </>
                        )}
                    </div>
                ))}
            </div>
            {(notice || last) && (
                <div className={css.toast} role="status">
                    <span>
                        {notice || last?.title + " hidden from For you."}
                    </span>
                    {last && !notice && (
                        <button
                            className={css.undoPick}
                            disabled={pending}
                            onClick={() => changePick(last, true)}
                        >
                            Undo
                        </button>
                    )}
                    <button
                        aria-label="Dismiss"
                        onClick={() => (notice ? setNotice("") : setUndo([]))}
                    >
                        <Icon name="x" size={15} />
                    </button>
                </div>
            )}
        </section>
    );
}

const verbs = {
    reviewed: "reviewed",
    rated: "rated",
    loved: "loved",
    listened: "listened to",
    revisited: "revisited",
};
function when(at: string, now: number | null) {
    const date = new Date(at);
    if (now !== null) {
        const minutes = Math.floor((now - date.getTime()) / 60000);
        if (minutes < 1) return "Just now";
        if (minutes < 60) return minutes + "m ago";
        if (minutes < 1440) return Math.floor(minutes / 60) + "h ago";
    }
    return date.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
    });
}

function Story({ item, now }: { item: Entry; now: number | null }) {
    const [expanded, setExpanded] = useState(false);
    const href = albumLink(item.mbid);
    const author = profileLink(item.handle);
    const long =
        !!item.body &&
        (item.body.length > 280 || item.body.split("\n").length > 5);
    return (
        <article className={css.story} data-story={item.id}>
            <div className={css.byline}>
                <Link href={author} prefetch={false}>
                    <Avatar
                        imageUrl={item.avatar}
                        name={item.handle}
                        seed={item.handle}
                        size={32}
                    />
                    <strong>{item.handle}</strong>
                </Link>
                <span>{verbs[item.kind]}</span>
                <time
                    dateTime={item.at}
                    title={new Date(item.at).toUTCString()}
                >
                    {when(item.at, now)}
                </time>
            </div>
            <div className={css.entry} data-review={!!item.body}>
                <Link href={href} prefetch={false} className={css.thumbnail}>
                    <CoverArt
                        src={art(item)}
                        seed={item.mbid}
                        title={item.title}
                        className="w-full h-full"
                    />
                </Link>
                <div className={css.info}>
                    <h2>
                        <Link href={href} prefetch={false}>
                            {item.title}
                        </Link>
                    </h2>
                    <div className={css.credit}>
                        {item.artistId ? (
                            <Link
                                href={"/artists/" + item.artistId}
                                prefetch={false}
                            >
                                {item.artist}
                            </Link>
                        ) : (
                            item.artist
                        )}
                        {item.year && " · " + item.year}
                    </div>
                </div>
                {item.rating !== null && (
                    <div className={css.rating}>
                        {item.rating.toFixed(1)}
                        <small> / 10</small>
                    </div>
                )}
                {item.body && (
                    <div className={css.quote}>
                        <p>
                            {long && !expanded
                                ? item.body
                                      .split("\n")
                                      .slice(0, 5)
                                      .join("\n")
                                      .slice(0, 280)
                                      .trimEnd() + "…"
                                : item.body}
                        </p>
                        {long && (
                            <button
                                aria-expanded={expanded}
                                onClick={() => setExpanded(!expanded)}
                            >
                                {expanded ? "Show less" : "Read more"}
                            </button>
                        )}
                    </div>
                )}
            </div>
            <Interactions entry={item} />
        </article>
    );
}

function Activity({ initial, handle }: { initial: HomeFeed; handle: string }) {
    const [data, setData] = useState(initial);
    const [now, setNow] = useState<number | null>(null);
    useEffect(() => {
        const tick = () => setNow(Date.now());
        tick();
        const timer = window.setInterval(tick, 60000);
        return () => window.clearInterval(timer);
    }, []);
    const [scope, setScope] = useState<Scope>(initial.scope);
    const [reviews, setReviews] = useState(false);
    const [busy, setBusy] = useState<"page" | "more" | null>(null);
    const [error, setError] = useState<"page" | "more" | null>(null);
    const controller = useRef<AbortController | null>(null);
    const pages = useRef(1);
    const preference = "melolist.feed." + handle;
    const load = useCallback(
        async (
            next: Scope,
            onlyReviews: boolean,
            previous?: HomeFeed,
            restore?: { pages: number; story: string; top: number },
        ) => {
            controller.current?.abort();
            const c = new AbortController();
            controller.current = c;
            const kind = previous ? "more" : "page";
            setBusy(kind);
            setError(null);
            setScope(next);
            setReviews(onlyReviews);
            const query = new URLSearchParams({ scope: next });
            if (onlyReviews) query.set("reviews", "1");
            // Refetch all visible pages so a private post cannot survive a change in audience.
            const items = new Map(
                previous?.items.map((item) => [item.id, item]),
            );
            let depth = previous ? pages.current : 0;
            let before = previous?.next;
            try {
                do {
                    if (before) query.set("before", before);
                    const r: HomeFeed = await request<HomeFeed>(
                        "users/me/feed?" + query,
                        "GET",
                        undefined,
                        c.signal,
                    );
                    if (c.signal.aborted) return;
                    for (const item of r.items) items.set(item.id, item);
                    before = r.next;
                    depth++;
                } while (before && restore && depth < restore.pages);
                pages.current = depth;
                setData({
                    scope: next,
                    items: Array.from(items.values()),
                    next: before,
                });
                try {
                    sessionStorage.setItem(
                        preference,
                        next + (onlyReviews ? ":reviews" : ""),
                    );
                } catch {
                    /* The active filter still works without storage. */
                }
                if (restore)
                    requestAnimationFrame(() => {
                        if (c.signal.aborted) return;
                        const article = document.querySelector(
                            `[data-story="${CSS.escape(restore.story)}"]`,
                        );
                        if (article)
                            window.scrollBy(
                                0,
                                article.getBoundingClientRect().top -
                                    restore.top,
                            );
                        const state = { ...history.state };
                        delete state.feedReturn;
                        history.replaceState(state, "");
                    });
            } catch {
                if (!c.signal.aborted) setError(kind);
            } finally {
                if (!c.signal.aborted) setBusy(null);
            }
        },
        [preference],
    );
    useEffect(() => {
        const saved = history.state?.feedReturn;
        if (saved?.owner === preference)
            void load(saved.scope, saved.reviews, undefined, saved);
        else {
            try {
                const [filter, only] =
                    sessionStorage.getItem(preference)?.split(":") ?? [];
                if (
                    filter === "following" ||
                    filter === "community" ||
                    filter === "mine"
                )
                    void load(filter, only === "reviews");
            } catch {
                /* Use the server's default feed. */
            }
        }
        return () => controller.current?.abort();
    }, [preference, load]);
    return (
        <section
            aria-label="Activity feed"
            className={css.feed}
            onClickCapture={(e) => {
                if (
                    !(e.target instanceof Element) ||
                    e.metaKey ||
                    e.ctrlKey ||
                    e.shiftKey ||
                    e.altKey
                )
                    return;
                const story = e.target
                    .closest("a")
                    ?.closest<HTMLElement>("[data-story]");
                if (story)
                    history.replaceState(
                        {
                            ...history.state,
                            feedReturn: {
                                owner: preference,
                                scope,
                                reviews,
                                pages: pages.current,
                                story: story.dataset.story,
                                top: story.getBoundingClientRect().top,
                            },
                        },
                        "",
                    );
            }}
        >
            <div className={"ui-tabs " + css.filters}>
                <button
                    aria-pressed={scope === "following"}
                    onClick={() => load("following", reviews)}
                >
                    Following
                </button>
                <button
                    aria-label="Community feed"
                    aria-pressed={scope === "community"}
                    onClick={() => load("community", reviews)}
                >
                    Community<span className={css.scopeDetail}> feed</span>
                </button>
                <button
                    aria-pressed={scope === "mine"}
                    onClick={() => load("mine", reviews)}
                >
                    You
                </button>
                <button
                    aria-label="Reviews only"
                    className={css.reviews}
                    aria-pressed={reviews}
                    onClick={() => load(scope, !reviews)}
                >
                    <Icon name={reviews ? "check" : "edit"} size={14} />
                    <span>
                        Reviews<span> only</span>
                    </span>
                </button>
                <button
                    className={css.refresh}
                    aria-label="Refresh activity"
                    disabled={!!busy}
                    onClick={() => load(scope, reviews)}
                >
                    <Icon name="rotate" size={16} />
                    <span>Refresh</span>
                </button>
            </div>
            <div aria-busy={!!busy}>
                {busy === "page" ? (
                    <div className={css.loading} role="status">
                        Loading activity…
                    </div>
                ) : (
                    error !== "page" &&
                    (data.items.length ? (
                        data.items.map((item) => (
                            <Story key={item.id} item={item} now={now} />
                        ))
                    ) : (
                        <EmptyState
                            title={
                                reviews
                                    ? "No reviews here yet"
                                    : scope === "following"
                                      ? "Your following feed is quiet"
                                      : scope === "mine"
                                        ? "Your activity will appear here"
                                        : "No activity from other listeners yet"
                            }
                            action={
                                <Button
                                    onClick={() =>
                                        reviews
                                            ? load(scope, false)
                                            : search(scope === "following")
                                    }
                                >
                                    {reviews
                                        ? "Show all activity"
                                        : scope === "following"
                                          ? "Find people"
                                          : "Find music"}
                                </Button>
                            }
                        >
                            {reviews
                                ? "Switch back to see ratings and listens."
                                : scope === "following"
                                  ? "Follow listeners to see what they’re playing, rating and reviewing."
                                  : scope === "mine"
                                    ? "Rate an album, log a listen or write a review."
                                    : "Find an album to rate or review, or look up a friend."}
                        </EmptyState>
                    ))
                )}
                {!busy && !error && !data.next && data.items.length > 0 && (
                    <div className={css.caughtUp}>
                        <p>You’re all caught up.</p>
                        {scope === "following" && (
                            <Button
                                tone="secondary"
                                className={css.more}
                                onClick={() => load("community", reviews)}
                            >
                                See community activity
                            </Button>
                        )}
                    </div>
                )}
                {error ? (
                    <div className={css.empty} role="alert">
                        Couldn’t load activity.{" "}
                        <Button
                            tone="secondary"
                            onClick={() =>
                                load(
                                    scope,
                                    reviews,
                                    error === "more" ? data : undefined,
                                )
                            }
                        >
                            Try again
                        </Button>
                    </div>
                ) : (
                    data.next &&
                    busy !== "page" && (
                        <Button
                            tone="secondary"
                            className={css.more}
                            onClick={() => load(scope, reviews, data)}
                            disabled={!!busy}
                        >
                            {busy ? "Loading…" : "Show more"}
                        </Button>
                    )
                )}
            </div>
        </section>
    );
}
function Listeners({ people }: { people: HomeDiscovery["people"] }) {
    const [saving, setSaving] = useState<string | null>(null);
    const [message, setMessage] = useState("");
    const [done, setDone] = useState<string[]>([]);
    async function follow(handle: string) {
        setSaving(handle);
        setMessage("");
        try {
            const result = await request<{ pending: boolean }>(
                "users/" + encodeURIComponent(handle) + "/follow",
                "PUT",
            );
            setMessage(
                result.pending
                    ? "Request sent to @" + handle
                    : "Following @" + handle,
            );
            setDone((old) => [...old, handle]);
        } catch {
            setMessage("Couldn’t follow @" + handle + ". Try again.");
        } finally {
            setSaving(null);
        }
    }
    return (
        <section className={css.people}>
            <div className={css.heading}>
                <h2>People to follow</h2>
                <button onClick={() => search(true)}>
                    Find users <Icon name="search" size={14} />
                </button>
            </div>
            {!people.length && (
                <p className={css.hint}>
                    Search by @username to find friends on MeloList.
                </p>
            )}
            {people.map((p) => (
                <div key={p.handle} className={css.person}>
                    <Link href={profileLink(p.handle)} prefetch={false}>
                        <Avatar
                            name={p.handle}
                            imageUrl={p.avatar}
                            size={42}
                            seed={p.handle}
                        />
                        <span className={css.copy}>
                            <strong>{p.handle}</strong>
                            <small>
                                {p.shared
                                    ? p.shared +
                                      (p.shared === 1
                                          ? " release rated by both"
                                          : " releases rated by both")
                                    : "View profile"}
                            </small>
                        </span>
                    </Link>
                    {done.includes(p.handle) ? (
                        <Icon name="check" size={17} />
                    ) : (
                        <Button
                            tone="secondary"
                            aria-label={"Follow @" + p.handle}
                            disabled={!!saving}
                            onClick={() => follow(p.handle)}
                        >
                            {saving === p.handle ? "Saving…" : "Follow"}
                        </Button>
                    )}
                </div>
            ))}
            {message && (
                <p role="status" className={css.hint}>
                    {message}
                </p>
            )}
        </section>
    );
}

function Library({ handle, data }: { handle: string; data: Dashboard }) {
    const { summary: s, listening } = data;
    return (
        <section className={css.library}>
            <div className={css.heading}>
                <h2>Your library</h2>
                <Link href="/library">
                    Open <Icon name="chev-right" size={14} />
                </Link>
            </div>
            {s.libraryItems || s.owned ? (
                <>
                    <Link
                        href="/library?view=stats"
                        className={css.stats}
                        aria-label="View your library stats"
                    >
                        {[
                            [s.libraryItems, "Albums heard"],
                            [s.tracksRated, "Tracks rated"],
                            [s.owned, "Owned"],
                        ].map(([value, label]) => (
                            <div key={label}>
                                <strong>{value}</strong>
                                <small>{label}</small>
                            </div>
                        ))}
                    </Link>
                    <Link href={profileLink(handle)} className={css.week}>
                        Last 7 days · {s.recentAdditions}{" "}
                        {s.recentAdditions === 1 ? "addition" : "additions"} ·{" "}
                        {s.recentReviews}{" "}
                        {s.recentReviews === 1 ? "review" : "reviews"}
                    </Link>
                </>
            ) : (
                <>
                    <p className={css.hint}>
                        Rate an album or add a favorite to personalize your
                        picks.
                    </p>
                    <Button className={css.find} onClick={() => search()}>
                        <Icon name="search" size={16} /> Find music
                    </Button>
                </>
            )}
            {!!listening.length && (
                <div className={css.listening}>
                    <h3>Want to listen</h3>
                    <div>
                        {listening.map(({ releaseGroup: g, id }) => (
                            <Link
                                key={id}
                                href={g.mbid ? albumLink(g.mbid) : "/library"}
                                title={g.title + " · " + g.primaryArtistCredit}
                                prefetch={false}
                            >
                                <CoverArt
                                    src={g.coverArtUrl}
                                    title={g.title}
                                    seed={g.mbid ?? id}
                                    className="w-full h-full"
                                />
                            </Link>
                        ))}
                    </div>
                </div>
            )}
        </section>
    );
}

export function HomeView({
    handle,
    dashboard,
    discovery,
    initialFeed,
}: {
    handle: string;
    dashboard: Dashboard;
    discovery: HomeDiscovery | null;
    initialFeed: HomeFeed;
}) {
    const router = useRouter();
    const quiet =
        initialFeed.scope !== "following" || !initialFeed.items.length;
    const showFeed =
        initialFeed.items.length > 0 ||
        dashboard.summary.libraryItems > 0 ||
        dashboard.summary.reviews > 0;
    const [explore, setExplore] = useState(false);
    return (
        <Main className={"ui-frame " + css.page}>
            {showFeed ? (
                <PageTitle
                    actions={
                        <Button
                            className={css.mobile}
                            tone="secondary"
                            onClick={() => setExplore(!explore)}
                        >
                            {explore ? "Activity" : "Picks"}{" "}
                            <Icon name="chev-right" size={16} />
                        </Button>
                    }
                >
                    <span className={css.desktop}>Recent activity</span>
                    <span className={css.mobile}>
                        {explore ? "Picks" : "Activity"}
                    </span>
                </PageTitle>
            ) : (
                <PageTitle>What did you play today?</PageTitle>
            )}
            {quiet && <NextListen handle={handle} dashboard={dashboard} />}
            <div>
                <div
                    className={showFeed ? css.columns : css.solo}
                    data-explore={explore}
                >
                    {showFeed && (
                        <Activity handle={handle} initial={initialFeed} />
                    )}
                    <aside className={css.side}>
                        {discovery ? (
                            <Shelf
                                discovery={discovery}
                                handle={handle}
                                explore={explore}
                                setExplore={setExplore}
                            />
                        ) : (
                            <div className={css.warning} role="alert">
                                Couldn’t load recommendations.{" "}
                                <button onClick={() => router.refresh()}>
                                    Try again
                                </button>
                            </div>
                        )}
                        {discovery && <Listeners people={discovery.people} />}
                        {(!quiet ||
                            dashboard.summary.libraryItems > 0 ||
                            dashboard.summary.owned > 0) && (
                            <Library handle={handle} data={dashboard} />
                        )}
                        {!!dashboard.reviews.length && (
                            <section>
                                <div className={css.heading}>
                                    <h2>Your reviews</h2>
                                    <Link href="/reviews">
                                        View all{" "}
                                        <Icon name="chev-right" size={14} />
                                    </Link>
                                </div>
                                {dashboard.reviews.map((r) => (
                                    <Link
                                        key={r.id}
                                        href={"/reviews#review-" + r.id}
                                        className={css.personal}
                                    >
                                        <CoverArt
                                            alt=""
                                            src={r.releaseGroup.coverArtUrl}
                                            seed={r.id}
                                            title={r.releaseGroup.title}
                                            size={44}
                                        />
                                        <span className={css.copy}>
                                            <strong>
                                                {r.releaseGroup.title}
                                            </strong>
                                            <small>
                                                {
                                                    r.releaseGroup
                                                        .primaryArtistCredit
                                                }
                                            </small>
                                        </span>
                                        <b>{r.rating.toFixed(1)}</b>
                                    </Link>
                                ))}
                            </section>
                        )}
                    </aside>
                </div>
            </div>
        </Main>
    );
}

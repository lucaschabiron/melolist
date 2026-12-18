"use client";

import { reviewFields } from "@melolist/api/reviews";
import { request } from "./album-client";
import {
    useLayoutEffect,
    useEffect,
    useRef,
    useState,
    type ReactNode,
} from "react";
import { Icon } from "../../_components/primitives";
import {
    coverOptions,
    parseRating,
    type Album,
    type Review,
    type ReviewDraft,
} from "./album-data";
import css from "./album.module.css";

export function Glyph({
    name,
    size = 17,
    filled = false,
}: {
    name:
        | "star"
        | "share"
        | "expand"
        | "clock"
        | "headphones"
        | "check"
        | "album";
    size?: number;
    filled?: boolean;
}) {
    return (
        <svg
            aria-hidden="true"
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            {name === "star" && (
                <path
                    fill={filled ? "currentColor" : "none"}
                    d="m12 2.8 2.8 6 6.6.7-4.9 4.7 1.3 6.6-5.8-3.3-5.8 3.3 1.3-6.6-4.9-4.7 6.6-.7Z"
                />
            )}
            {name === "share" && (
                <path d="M12 15V3m-5 5 5-5 5 5M5 11H3v9h18v-9h-2" />
            )}
            {name === "expand" && (
                <path d="M4 9V4h5M15 4h5v5M4 15v5h5m6 0h5v-5" />
            )}
            {name === "clock" && (
                <>
                    <circle cx={12} cy={12} r={9} />
                    <path d="M12 7v5l3 2" />
                </>
            )}
            {name === "headphones" && (
                <path d="M3 15v-3a9 9 0 0 1 18 0v3M3 15q0-2 2-2h2v7H5q-2 0-2-2zm18 0q0-2-2-2h-2v7h2q2 0 2-2z" />
            )}
            {name === "check" && <path d="m5 12 4 4 10-10" />}
            {name === "album" && (
                <>
                    <rect x="3" y="3" width="18" height="18" rx="3" />
                    <circle cx="12" cy="12" r="5.5" />
                    <circle cx="12" cy="12" r="1" />
                </>
            )}
        </svg>
    );
}

export function Modal({
    label,
    children,
    close,
    busy = false,
    wide = false,
}: {
    label: string;
    children: ReactNode;
    close: () => void;
    busy?: boolean;
    wide?: boolean;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    useLayoutEffect(() => {
        const el = ref.current!;
        const opener = document.activeElement;
        const region = opener?.closest("article, section, main");
        const viewport = window.visualViewport;
        const fit = () => {
            if (!viewport) return;
            el.style.setProperty("--visible-height", viewport.height + "px");
            el.style.setProperty("--visible-top", viewport.offsetTop + "px");
        };
        fit();
        viewport?.addEventListener("resize", fit);
        viewport?.addEventListener("scroll", fit);
        el.showModal();
        el.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
        return () => {
            el.close();
            viewport?.removeEventListener("resize", fit);
            viewport?.removeEventListener("scroll", fit);
            // Restore immediately for chained dialogs, then handle a removed
            // or temporarily disabled trigger after React commits the update.
            if (opener instanceof HTMLElement && opener.isConnected)
                opener.focus({ preventScroll: true });
            queueMicrotask(() => {
                if (
                    document.activeElement !== document.body ||
                    document.querySelector("dialog[open]")
                )
                    return;
                const target =
                    opener instanceof HTMLElement &&
                    opener.isConnected &&
                    !opener.matches(":disabled")
                        ? opener
                        : (region?.isConnected
                              ? region
                              : document.querySelector("main")
                          )?.querySelector<HTMLElement>(
                              "button:not(:disabled),a[href]",
                          );
                target?.focus({ preventScroll: true });
            });
        };
    }, []);
    return (
        <dialog
            ref={ref}
            aria-label={label}
            className={wide ? css.zoom : css.dialog}
            onCancel={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!busy) close();
            }}
            onClick={(e) => {
                if (e.target === e.currentTarget && !busy) close();
            }}
        >
            <div>
                <button
                    type="button"
                    className={css.close}
                    disabled={busy}
                    onClick={close}
                    aria-label="Close"
                >
                    <Icon name="x" />
                </button>
                {children}
            </div>
        </dialog>
    );
}

export function Artwork({ album }: { album: Album }) {
    const [expanded, setExpanded] = useState(false);
    const [failed, setFailed] = useState<string[]>([]);
    const { preview, backup, full } = coverOptions(album);
    const url = [preview, backup].find((u) => !failed.includes(u));
    function fail(src: string) {
        setFailed((prev) => (prev.includes(src) ? prev : [...prev, src]));
    }
    return (
        <>
            <button
                className={css.art}
                type="button"
                disabled={!url}
                onClick={() => setExpanded(true)}
                aria-label="Enlarge album cover"
            >
                <span className={css.record} />
                {url && (
                    <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            alt={album.title + " cover"}
                            src={url}
                            fetchPriority="high"
                            onError={() => fail(url)}
                            ref={(img) => {
                                if (img?.complete && !img.naturalWidth)
                                    fail(url);
                            }}
                        />
                        <span className={css.expand}>
                            <Glyph name="expand" />
                        </span>
                    </>
                )}
            </button>
            {expanded && url && (
                <Modal
                    wide
                    close={() => setExpanded(false)}
                    label={album.title + " cover"}
                >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        alt={album.title + " cover"}
                        src={failed.includes(full) ? url : full}
                        onError={() => fail(full)}
                        style={{ backgroundImage: `url("${url}")` }}
                    />
                </Modal>
            )}
        </>
    );
}

export function Share() {
    const [state, setState] = useState<"copied" | "manual" | null>(null);
    useEffect(() => {
        if (state !== "copied") return;
        const timer = window.setTimeout(() => setState(null), 2100);
        return () => window.clearTimeout(timer);
    }, [state]);
    return (
        <>
            <button
                type="button"
                className={css.share}
                aria-label="Copy album link"
                title="Copy album link"
                onClick={async () => {
                    try {
                        await navigator.clipboard.writeText(
                            window.location.href,
                        );
                        setState("copied");
                    } catch {
                        setState("manual");
                    }
                }}
            >
                {state === "copied" ? (
                    <Glyph name="check" />
                ) : (
                    <Glyph name="share" />
                )}{" "}
                Copy link
            </button>
            {state === "copied" && (
                <span role="status" className={css.copied}>
                    Link copied
                </span>
            )}
            {state === "manual" && (
                <Modal close={() => setState(null)} label="Copy link">
                    <h2>Copy link</h2>
                    <input
                        aria-label="Album link"
                        value={window.location.href}
                        readOnly
                        onFocus={(e) => e.target.select()}
                    />
                </Modal>
            )}
        </>
    );
}

export function RatingBar({
    value,
    onChange,
    disabled = false,
}: {
    value: number | null;
    onChange: (rating: number) => void;
    disabled?: boolean;
}) {
    const [hover, setHover] = useState<number | null>(null);
    const [active, setActive] = useState<number | null>(null);
    const anchor = active ?? Math.max(1, Math.round(value ?? 1));
    return (
        <div
            className={css.bars}
            role="group"
            aria-label="Rating out of ten. Use arrows to explore, Enter or Space to select."
            onKeyDown={(e) => {
                const buttons = Array.from(
                    e.currentTarget.querySelectorAll("button"),
                );
                const index = buttons.findIndex((b) => b === e.target);
                if (index < 0) return;
                const next =
                    e.key === "Home"
                        ? 0
                        : e.key === "End"
                          ? 9
                          : e.key === "ArrowRight" || e.key === "ArrowUp"
                            ? Math.min(9, index + 1)
                            : e.key === "ArrowLeft" || e.key === "ArrowDown"
                              ? Math.max(0, index - 1)
                              : null;
                if (next === null) return;
                e.preventDefault();
                buttons[next]?.focus();
            }}
            onMouseLeave={() => setHover(null)}
        >
            {Array.from({ length: 10 }, (_, i) => (
                <button
                    type="button"
                    key={i}
                    tabIndex={anchor === i + 1 ? 0 : -1}
                    aria-pressed={value === i + 1}
                    aria-label={"Rate " + (i + 1) + " out of 10"}
                    title={String(i + 1)}
                    disabled={disabled}
                    onMouseEnter={() => setHover(i + 1)}
                    onFocus={() => {
                        setActive(i + 1);
                        setHover(null);
                    }}
                    onBlur={() => {
                        setActive(null);
                        setHover(null);
                    }}
                    onClick={() => {
                        onChange(i + 1);
                        setHover(null);
                    }}
                >
                    {(hover ?? active) === i + 1 && (
                        <small aria-hidden="true" className={css.ratingPreview}>
                            {i + 1}
                        </small>
                    )}
                    <span
                        style={{
                            width: `${Math.min(1, Math.max(0, (value ?? 0) - i)) * 100}%`,
                        }}
                    />
                </button>
            ))}
        </div>
    );
}

export function today() {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 10);
}
function DiaryChoice({
    date,
    change,
}: {
    date: string;
    change: (s: string) => void;
}) {
    return (
        <>
            <label
                style={{
                    display: "flex",
                    gap: 10,
                    alignItems: "center",
                    cursor: "pointer",
                }}
            >
                <input
                    type="checkbox"
                    checked={!!date}
                    onChange={(e) => change(e.target.checked ? today() : "")}
                    style={{
                        width: 18,
                        height: 18,
                        margin: 0,
                        accentColor: "var(--color-action)",
                    }}
                />
                Also log a listen in my diary
            </label>
            {date && (
                <label>
                    Listened on
                    <input
                        type="date"
                        required
                        max={today()}
                        value={date}
                        onChange={(e) => change(e.target.value)}
                    />
                </label>
            )}
        </>
    );
}

export function RatingEditor({
    title,
    initial,
    save,
    close,
    diary = false,
    preset,
}: {
    title: string;
    initial: number | null;
    diary?: boolean;
    preset?: number | null;
    save: (
        rating: number | null,
        date?: string,
        logId?: string,
    ) => Promise<void>;
    close: () => void;
}) {
    const [draft, setDraft] = useState((preset ?? initial)?.toFixed(1) ?? "");
    const [date, setDate] = useState("");
    const [logId] = useState(() => crypto.randomUUID());
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    const rating = parseRating(draft);
    async function commit(value: number | null) {
        if (busy) return;
        setBusy(true);
        try {
            await save(value, value !== null && date ? date : undefined, logId);
            close();
        } catch {
            setError(true);
            setBusy(false);
        }
    }
    return (
        <Modal label="Your rating" close={close} busy={busy}>
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    if (rating !== null) void commit(rating);
                }}
            >
                <h2>Rate {title}</h2>
                <Score draft={draft} setDraft={setDraft} />
                {diary && <DiaryChoice date={date} change={setDate} />}
                {error && (
                    <p role="alert">Couldn’t save your rating. Try again.</p>
                )}
                <div className={css.formButtons}>
                    {initial !== null && (
                        <button
                            type="button"
                            className={css.quiet}
                            disabled={busy}
                            onClick={() => void commit(null)}
                        >
                            Clear rating
                        </button>
                    )}
                    <button
                        className={css.primary}
                        disabled={busy || rating === null}
                    >
                        {busy ? "Saving…" : "Save rating"}
                    </button>
                </div>
            </form>
        </Modal>
    );
}

function Score({
    draft,
    required = false,
    setDraft,
}: {
    draft: string;
    required?: boolean;
    setDraft: (s: string) => void;
}) {
    const rating = parseRating(draft);
    return (
        <div className={css.scoreEditor}>
            <label>
                {required ? "Rating (required)" : "Rating"}{" "}
                <span>
                    <input
                        required={required}
                        aria-label="Rating"
                        inputMode="decimal"
                        value={draft}
                        placeholder="–"
                        onChange={(e) => setDraft(e.target.value)}
                    />{" "}
                    / 10
                </span>
            </label>
            <RatingBar
                value={rating}
                onChange={(n) => setDraft(n.toFixed(1))}
            />
            <small>0–10, decimals allowed</small>
            {draft && rating === null && (
                <p role="alert">
                    Use a number from 0 to 10 with up to one decimal place.
                </p>
            )}
        </div>
    );
}

export function ReviewEditor({
    album,
    review,
    initial,
    save,
    close,
}: {
    album: Pick<Album, "title" | "primaryArtistCredit">;
    review: Review | null;
    initial: number | null;
    save: (draft: ReviewDraft) => Promise<void>;
    close: () => void;
}) {
    const [draft, setDraft] = useState(
        (review?.rating ?? initial)?.toFixed(1) ?? "",
    );
    const [body, setBody] = useState(review?.body ?? "");
    const [tags, setTags] = useState(review?.tags.join(", ") ?? "");
    const [date, setDate] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const rating = parseRating(draft);
    const fields = reviewFields(rating, body, tags.split(","));
    const label = review ? "Edit review" : "Write a review";
    const [requestId] = useState(() => crypto.randomUUID());
    const [confirmDiscard, setConfirmDiscard] = useState(false);
    const [audience, setAudience] = useState<
        "public" | "private" | "loading" | "error"
    >("loading");
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        let controller: AbortController | undefined;
        const refresh = () => {
            controller?.abort();
            controller = new AbortController();
            const { signal } = controller;
            setAudience("loading");
            void request<{ isPrivate: boolean }>(
                "users/me",
                "GET",
                undefined,
                signal,
            )
                .then((me) => {
                    if (!signal.aborted)
                        setAudience(
                            typeof me.isPrivate !== "boolean"
                                ? "error"
                                : me.isPrivate
                                  ? "private"
                                  : "public",
                        );
                })
                .catch(() => {
                    if (!signal.aborted) setAudience("error");
                });
        };
        refresh();
        window.addEventListener("focus", refresh);
        return () => {
            controller?.abort();
            window.removeEventListener("focus", refresh);
        };
    }, [retry]);
    const ready = audience === "private" || audience === "public";
    const initialScore = review?.rating ?? initial;
    const dirty =
        body !== (review?.body ?? "") ||
        tags !== (review?.tags.join(", ") ?? "") ||
        rating !== initialScore ||
        (!!draft && rating === null) ||
        !!date;
    useEffect(() => {
        if (!dirty) return;
        function warn(e: BeforeUnloadEvent) {
            e.preventDefault();
            e.returnValue = true;
        }
        // Browser Back within the app does not fire beforeunload. Keep the
        // current route underneath the dialog until the draft is resolved.
        function guard() {
            history.pushState(
                { ...history.state, reviewEditor: requestId },
                "",
            );
        }
        function back() {
            guard();
            setConfirmDiscard(true);
        }
        guard();
        window.addEventListener("popstate", back);
        window.addEventListener("beforeunload", warn);
        return () => {
            window.removeEventListener("popstate", back);
            window.removeEventListener("beforeunload", warn);
            if (history.state?.reviewEditor === requestId) history.back();
        };
    }, [dirty, requestId]);
    function dismiss() {
        if (busy) return;
        if (dirty) setConfirmDiscard(true);
        else close();
    }
    return (
        <Modal label={label} close={dismiss} busy={busy}>
            <form
                className={css.reviewForm}
                onSubmit={async (e) => {
                    e.preventDefault();
                    if (busy || !ready || confirmDiscard || "error" in fields)
                        return;
                    setError("");
                    setBusy(true);
                    try {
                        await save({
                            ...(!review ? { requestId } : {}),
                            ...fields,
                            ...(date ? { listenedAt: date } : {}),
                        });
                        close();
                    } catch (err) {
                        setError(
                            err instanceof Error && err.message.includes("409")
                                ? "This review may already be saved. Check it in another tab before trying again."
                                : "Couldn’t save the review. Your draft is still here.",
                        );
                        setBusy(false);
                    }
                }}
            >
                <fieldset disabled={busy} className={css.reviewFields}>
                    <h2>{label}</h2>
                    <p>
                        {album.title} · {album.primaryArtistCredit}
                    </p>
                    <Score draft={draft} setDraft={setDraft} required />
                    <label>
                        Review (required)
                        <textarea
                            value={body}
                            rows={5}
                            required
                            placeholder="What stayed with you?"
                            onChange={(e) => setBody(e.target.value)}
                        />
                    </label>
                    <label>
                        Tags (optional, up to 12)
                        <input
                            placeholder="Separate with commas"
                            value={tags}
                            onChange={(e) => setTags(e.target.value)}
                        />
                    </label>
                    {"error" in fields && rating !== null && (body || tags) && (
                        <p role="alert">{fields.error}</p>
                    )}
                    {!review && <DiaryChoice date={date} change={setDate} />}
                </fieldset>
                <div className={css.reviewFooter}>
                    <p role="status">
                        {ready ? (
                            <strong>
                                {audience === "private"
                                    ? "Approved followers only."
                                    : "Public on the web."}
                            </strong>
                        ) : audience === "loading" ? (
                            "Checking visibility…"
                        ) : (
                            <>
                                Couldn’t verify visibility.{" "}
                                <button
                                    type="button"
                                    onClick={() => setRetry((n) => n + 1)}
                                >
                                    Retry
                                </button>
                            </>
                        )}{" "}
                        Saving it{" "}
                        {review?.isMain === false
                            ? "keeps your current album rating."
                            : "also updates your album rating."}
                    </p>
                    {error && <p role="alert">{error}</p>}
                    <div className={css.formButtons}>
                        <button
                            className={css.quiet}
                            disabled={busy}
                            type="button"
                            onClick={dismiss}
                        >
                            Cancel
                        </button>
                        <button
                            className={css.primary}
                            disabled={
                                busy ||
                                !ready ||
                                confirmDiscard ||
                                "error" in fields
                            }
                        >
                            {busy
                                ? "Saving…"
                                : review
                                  ? "Save changes"
                                  : "Save review"}
                        </button>
                    </div>
                </div>
            </form>
            {confirmDiscard && !busy && (
                <Modal
                    label="Discard draft?"
                    close={() => setConfirmDiscard(false)}
                >
                    <h2>Keep editing your review of {album.title}?</h2>
                    <p>Your unsaved changes will be lost.</p>
                    <div className={css.formButtons}>
                        <button
                            data-initial-focus
                            className={css.primary}
                            onClick={() => setConfirmDiscard(false)}
                        >
                            Keep writing
                        </button>
                        <button className={css.quiet} onClick={close}>
                            Discard changes
                        </button>
                    </div>
                </Modal>
            )}
        </Modal>
    );
}

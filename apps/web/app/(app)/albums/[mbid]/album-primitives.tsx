"use client";
import { Button } from "../../../_ui/controls";

import { profileAudience } from "../../audience";
import { reviewFields } from "@melolist/api/reviews";
import { request } from "./album-client";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { Glyph } from "../../../_ui/icons";
import { Modal } from "../../../_ui/dialog";
import {
    coverOptions,
    parseRating,
    type Album,
    type Review,
    type ReviewDraft,
} from "./album-data";
import css from "./album.module.css";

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
                            width={500}
                            height={500}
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
                        width={1000}
                        height={1000}
                        src={failed.includes(full) ? url : full}
                        onError={() => fail(full)}
                        style={{ backgroundImage: `url("${url}")` }}
                    />
                </Modal>
            )}
        </>
    );
}

export function Share({ album, edition }: { album: string; edition?: string }) {
    const label = edition ? "edition" : "album";
    const url = new URL("/albums/" + album, window.location.origin);
    if (edition) url.searchParams.set("edition", edition);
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
                aria-label={"Copy " + label + " link"}
                title={"Copy " + label + " link"}
                onClick={async () => {
                    try {
                        await navigator.clipboard.writeText(url.href);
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
                <span role="status">
                    {state === "copied"
                        ? "Link copied"
                        : "Copy " + label + " link"}
                </span>
            </button>
            {state === "manual" && (
                <Modal close={() => setState(null)} label="Copy link">
                    <h2>Copy link</h2>
                    <input
                        aria-label={edition ? "Edition link" : "Album link"}
                        value={url.href}
                        readOnly
                        onFocus={(e) => e.target.select()}
                    />
                </Modal>
            )}
        </>
    );
}

function RatingBar({
    value,
    onChange,
}: {
    value: number | null;
    onChange: (rating: number) => void;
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
                    name="logListen"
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
                        name="listenedAt"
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
}: {
    title: string;
    initial: number | null;
    diary?: boolean;
    save: (
        rating: number | null,
        date?: string,
        logId?: string,
    ) => Promise<void>;
    close: () => void;
}) {
    const [draft, setDraft] = useState(initial?.toFixed(1) ?? "");
    const [date, setDate] = useState("");
    const [logId] = useState(() => crypto.randomUUID());
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    const [confirmClear, setConfirmClear] = useState(false);
    const rating = parseRating(draft);
    async function commit(value: number | null) {
        if (busy) return;
        setBusy(true);
        setError(false);
        try {
            await save(value, value !== null && date ? date : undefined, logId);
            close();
        } catch {
            setError(true);
            setBusy(false);
        }
    }
    if (confirmClear && initial !== null) {
        const cancel = () => {
            setError(false);
            setConfirmClear(false);
        };
        return (
            <Modal
                key="confirm"
                label="Clear rating?"
                close={cancel}
                busy={busy}
            >
                <h2>Clear rating?</h2>
                <p>
                    This removes your {initial.toFixed(1)} rating for {title}. A
                    score of 0.0 is a separate rating.
                </p>
                {error && (
                    <p role="alert">Couldn’t remove your rating. Try again.</p>
                )}
                <div className="ui-actions">
                    <Button
                        tone="secondary"
                        disabled={busy}
                        data-initial-focus
                        onClick={cancel}
                    >
                        Keep rating
                    </Button>
                    <Button
                        tone="danger"
                        disabled={busy}
                        onClick={() => void commit(null)}
                    >
                        {busy ? "Clearing…" : "Clear rating"}
                    </Button>
                </div>
            </Modal>
        );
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
                <div className="ui-actions">
                    {initial !== null && (
                        <Button
                            type="button"
                            tone="quiet"
                            disabled={busy}
                            onClick={() => {
                                setError(false);
                                setConfirmClear(true);
                            }}
                        >
                            Clear rating
                        </Button>
                    )}
                    <Button type="submit" disabled={busy || rating === null}>
                        {busy ? "Saving…" : "Save rating"}
                    </Button>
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
                        name="rating"
                        autoComplete="off"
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
    const submit = useRef<HTMLButtonElement>(null);
    useLayoutEffect(() => {
        if (error) submit.current?.focus();
    }, [error]);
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
                className="ui-dialog-form"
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
                <div className="ui-dialog-body">
                    <fieldset disabled={busy}>
                        <h2>{label}</h2>
                        <p>
                            {album.title} · {album.primaryArtistCredit}
                        </p>
                        <Score draft={draft} setDraft={setDraft} required />
                        <label>
                            Review (required)
                            <textarea
                                name="review"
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
                                name="tags"
                                autoComplete="off"
                                value={tags}
                                onChange={(e) => setTags(e.target.value)}
                            />
                        </label>
                        {"error" in fields &&
                            rating !== null &&
                            (body || tags) && (
                                <p role="alert">{fields.error}</p>
                            )}
                        {!review && (
                            <DiaryChoice date={date} change={setDate} />
                        )}
                    </fieldset>
                </div>
                <div className="ui-dialog-footer">
                    <p role="status">
                        {ready ? (
                            <strong>
                                {profileAudience(audience === "private")}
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
                    <div className="ui-actions">
                        <Button
                            tone="quiet"
                            disabled={busy}
                            type="button"
                            onClick={dismiss}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            ref={submit}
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
                        </Button>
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
                    <div className="ui-actions">
                        <Button
                            data-initial-focus
                            onClick={() => setConfirmDiscard(false)}
                        >
                            Keep writing
                        </Button>
                        <Button tone="quiet" onClick={close}>
                            Discard changes
                        </Button>
                    </div>
                </Modal>
            )}
        </Modal>
    );
}

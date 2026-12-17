"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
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
    useEffect(() => {
        const el = ref.current!;
        const prev = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        el.showModal();
        return () => {
            el.close();
            document.body.style.overflow = prev;
        };
    }, []);
    return (
        <dialog
            ref={ref}
            aria-label={label}
            className={wide ? css.zoom : css.dialog}
            onCancel={(e) => {
                e.preventDefault();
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
            {url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img className={css.glow} alt="" src={url} />
            )}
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
                )}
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
    return (
        <div
            className={css.bars}
            role="group"
            aria-label="Rating out of ten"
            onMouseLeave={() => setHover(null)}
        >
            {Array.from({ length: 10 }, (_, i) => (
                <button
                    type="button"
                    key={i}
                    aria-label={`Rate ${i + 1} out of 10`}
                    title={String(i + 1)}
                    disabled={disabled}
                    onMouseEnter={() => setHover(i + 1)}
                    onFocus={() => setHover(i + 1)}
                    onBlur={() => setHover(null)}
                    onClick={() => {
                        onChange(i + 1);
                        setHover(null);
                    }}
                >
                    <span
                        style={{
                            width: `${Math.min(1, Math.max(0, (hover ?? value ?? 0) - i)) * 100}%`,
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
                        accentColor: "#f3c27b",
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
    setDraft,
}: {
    draft: string;
    setDraft: (s: string) => void;
}) {
    const rating = parseRating(draft);
    return (
        <div className={css.scoreEditor}>
            <label>
                Rating{" "}
                <span>
                    <input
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
    album: Album;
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
    const [error, setError] = useState(false);
    const rating = parseRating(draft);
    const labels = Array.from(
        new Set(
            tags
                .split(",")
                .map((t) => t.trim())
                .filter(Boolean),
        ),
    );
    const label = review ? "Edit review" : "Write a review";
    return (
        <Modal label={label} close={close} busy={busy}>
            <form
                onSubmit={async (e) => {
                    e.preventDefault();
                    if (
                        busy ||
                        rating === null ||
                        !body.trim() ||
                        labels.length > 12
                    )
                        return;
                    setBusy(true);
                    try {
                        await save({
                            body: body.trim(),
                            rating,
                            tags: labels,
                            ...(date ? { listenedAt: date } : {}),
                        });
                        close();
                    } catch {
                        setError(true);
                        setBusy(false);
                    }
                }}
            >
                <h2>{label}</h2>
                <p>
                    {album.title} · {album.primaryArtistCredit}
                </p>
                <Score draft={draft} setDraft={setDraft} />
                <label>
                    Review
                    <textarea
                        value={body}
                        rows={5}
                        required
                        placeholder="What stayed with you?"
                        onChange={(e) => setBody(e.target.value)}
                    />
                </label>
                <label>
                    Tags
                    <input
                        placeholder="Separate with commas"
                        value={tags}
                        onChange={(e) => setTags(e.target.value)}
                    />
                </label>
                {labels.length > 12 && <p role="alert">Use up to 12 tags.</p>}
                {!review && <DiaryChoice date={date} change={setDate} />}
                <p>
                    Your review follows your profile privacy settings. Saving it
                    {review && "isMain" in review && !review.isMain
                        ? "keeps your current album rating."
                        : "also updates your album rating."}
                </p>
                {error && (
                    <p role="alert">
                        Couldn’t save the review. Your draft is still here.
                    </p>
                )}
                <div className={css.formButtons}>
                    <button
                        className={css.quiet}
                        disabled={busy}
                        type="button"
                        onClick={close}
                    >
                        Cancel
                    </button>
                    <button
                        className={css.primary}
                        disabled={
                            busy ||
                            rating === null ||
                            !body.trim() ||
                            labels.length > 12
                        }
                    >
                        {busy
                            ? "Saving…"
                            : review
                              ? "Save changes"
                              : "Save review"}
                    </button>
                </div>
            </form>
        </Modal>
    );
}

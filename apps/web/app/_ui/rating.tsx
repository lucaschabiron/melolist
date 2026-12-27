"use client";
import { useAudience } from "../lib/use-audience";
import { trackAction } from "../lib/analytics";
import { useEffect, useId, useRef, useState } from "react";
import { parseRating } from "../lib/ratings";
import { today } from "../lib/display-date";
import { Button } from "./controls";
import { DialogForm, Modal } from "./dialog";
import css from "./rating.module.css";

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
                    {[1, 5, 10].includes(i + 1) && (
                        <small aria-hidden="true" className={css.tick}>
                            {i + 1}
                        </small>
                    )}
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

export function RatingVisibility({
    track = false,
    listenOnly = false,
}: {
    track?: boolean;
    listenOnly?: boolean;
}) {
    const { audience, retry } = useAudience();
    return (
        <p role="status">
            {audience === "loading" ? (
                "Checking visibility…"
            ) : audience === "error" ? (
                <>
                    Visibility depends on your profile settings.{" "}
                    <button className="underline" type="button" onClick={retry}>
                        Check again
                    </button>
                </>
            ) : (
                <>
                    {audience === "private"
                        ? "Only approved followers"
                        : "Members"}{" "}
                    can see your{" "}
                    {track
                        ? "track rating."
                        : listenOnly
                          ? "listening activity."
                          : "rating and activity."}
                </>
            )}
            {!track && " Only you can read your diary notes."}
        </p>
    );
}

export function ListenDate({
    date,
    change,
}: {
    date: string;
    change: (s: string) => void;
}) {
    const hint = useId();
    const invalid = !date || date > today();
    return (
        <>
            <label>
                Listened on
                <input
                    type="date"
                    name="listenedAt"
                    required
                    max={today()}
                    value={date}
                    aria-invalid={invalid || undefined}
                    aria-describedby={invalid ? hint : undefined}
                    onChange={(e) => change(e.target.value)}
                />
            </label>
            {invalid && (
                <p role="alert" id={hint}>
                    Choose today or an earlier date.
                </p>
            )}
        </>
    );
}

export function DiaryChoice({
    date,
    change,
}: {
    date: string | null;
    change: (s: string | null) => void;
}) {
    return (
        <>
            <label className={css.logListen}>
                <input
                    type="checkbox"
                    name="logListen"
                    checked={date !== null}
                    onChange={(e) => change(e.target.checked ? today() : null)}
                />
                Also log a listen in my diary
            </label>
            {date !== null && <ListenDate date={date} change={change} />}
        </>
    );
}

export function RatingEditor({
    title,
    initial,
    save,
    close,
    diary = false,
    track = false,
}: {
    title: string;
    initial: number | null;
    diary?: boolean;
    track?: boolean;
    save: (
        rating: number | null,
        date?: string,
        logId?: string,
    ) => Promise<void>;
    close: () => void;
}) {
    const opened = useRef(false);
    useEffect(() => {
        if (!opened.current) trackAction("rating-started");
        opened.current = true;
    }, []);
    const [draft, setDraft] = useState(initial?.toFixed(1) ?? "");
    const [date, setDate] = useState<string | null>(null);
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
            <DialogForm
                busy={busy}
                onSave={() => {
                    if (rating !== null) return commit(rating);
                }}
                error={
                    error ? "Couldn’t save your rating. Try again." : undefined
                }
                actions={
                    <>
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
                        <Button
                            type="submit"
                            disabled={
                                busy ||
                                rating === null ||
                                date === "" ||
                                (!!date && date > today())
                            }
                        >
                            {busy
                                ? "Saving…"
                                : date !== null
                                  ? "Save rating and listen"
                                  : "Save rating"}
                        </Button>
                    </>
                }
            >
                <h2>Rate {title}</h2>
                <Score draft={draft} setDraft={setDraft} />
                {diary && <DiaryChoice date={date} change={setDate} />}
                {(diary || track) && <RatingVisibility track={track} />}
            </DialogForm>
        </Modal>
    );
}

export function Score({
    draft,
    required = false,
    setDraft,
}: {
    draft: string;
    required?: boolean;
    setDraft: (s: string) => void;
}) {
    const rating = parseRating(draft);
    const description = useId();
    return (
        <div className={css.scoreEditor}>
            <label>
                {required ? "Rating (required)" : "Rating"}{" "}
                <span>
                    <input
                        required={required}
                        aria-label="Rating"
                        aria-invalid={
                            draft && rating === null ? true : undefined
                        }
                        aria-describedby={description}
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
            {draft && rating === null ? (
                <p id={description} role="alert">
                    Use a number from 0 to 10 with up to one decimal place.
                </p>
            ) : (
                <small id={description}>
                    Type 0–10 above, including decimals.
                </small>
            )}
        </div>
    );
}

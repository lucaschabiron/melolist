"use client";
import { parseRating } from "../../../lib/ratings";
import { DiaryChoice, Score } from "../../../_ui/rating";
import { Button } from "../../../_ui/controls";

import { profileAudience } from "../../audience";
import { reviewFields } from "@melolist/api/reviews";
import { request } from "./album-client";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { Glyph } from "../../../_ui/icons";
import { DialogForm, Modal } from "../../../_ui/dialog";
import {
    coverOptions,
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
            <DialogForm
                busy={busy}
                error={error}
                onSave={async () => {
                    if (!ready || confirmDiscard || "error" in fields) return;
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
                notice={
                    <>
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
                    </>
                }
                actions={
                    <>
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
                    </>
                }
            >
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
                {"error" in fields && rating !== null && (body || tags) && (
                    <p role="alert">{fields.error}</p>
                )}
                {!review && <DiaryChoice date={date} change={setDate} />}
            </DialogForm>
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

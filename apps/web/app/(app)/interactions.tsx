"use client";
import { Button } from "../_ui/controls";
import { Avatar } from "../_ui/artwork";

import type { CommentPage, Reactions } from "@melolist/api";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { apiBaseUrl } from "../../lib/config";

import css from "./interactions.module.css";

type Reply = CommentPage["items"][number];
const maxLength = 1000;

async function send<T>(
    path: string,
    method = "GET",
    body?: unknown,
): Promise<T> {
    const response = await fetch(
        new URL("users/activity/" + path, apiBaseUrl),
        {
            credentials: "include",
            method,
            cache: "no-store",
            signal: AbortSignal.timeout(15000),
            ...(body
                ? {
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(body),
                  }
                : {}),
        },
    );
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
}

function Glyph({
    heart,
    filled = false,
}: {
    heart?: boolean;
    filled?: boolean;
}) {
    return (
        <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill={filled ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {heart ? (
                <path d="M12 20.7 4 13C-1 7.7 5.2.1 11 5.5l1 1 1-1C18.8.1 25 7.7 20 13Z" />
            ) : (
                <path d="M20.9 11.6c0 4.7-4 8.5-9 8.5a9.5 9.5 0 0 1-4.1-.9l-5 1.4 1.5-4.7a8.2 8.2 0 0 1-1.4-4.3c0-4.7 4-8.5 9-8.5s9 3.8 9 8.5Z" />
            )}
        </svg>
    );
}

export function Interactions({ entry }: { entry: Reactions & { id: string } }) {
    const panel = useId();
    const [likes, setLikes] = useState(entry.likes);
    const [liked, setLiked] = useState(entry.liked);
    const [liking, setLiking] = useState(false);
    const [likeError, setLikeError] = useState(false);
    const [count, setCount] = useState(entry.comments);
    const [open, setOpen] = useState(false);
    const [thread, setThread] = useState<CommentPage | null>(null);
    const [busy, setBusy] = useState<
        "opening" | "posting" | "older" | "deleting" | null
    >(null);
    const [error, setError] = useState("");
    const [draft, setDraft] = useState("");
    const [confirmId, setConfirmId] = useState<string | null>(null);
    const draftId = useRef<string | null>(null);
    const path = entry.id + "/comments";
    async function toggleLike() {
        if (liking) return;
        setLiking(true);
        setLikeError(false);
        setLiked(!liked);
        setLikes(likes + (liked ? -1 : 1));
        try {
            const result = await send<Pick<Reactions, "liked" | "likes">>(
                entry.id + "/like",
                liked ? "DELETE" : "PUT",
            );
            setLiked(result.liked);
            setLikes(result.likes);
        } catch {
            setLiked(liked);
            setLikes(likes);
            setLikeError(true);
        } finally {
            setLiking(false);
        }
    }
    function fail(e: unknown, message: string) {
        if (e instanceof Error && e.message === "404") {
            setThread(null);
            setError(
                "This conversation has changed or is no longer available.",
            );
        } else setError(message);
    }
    async function load(older = false) {
        if (busy) return;
        setBusy(older ? "older" : "opening");
        setError("");
        if (!older) {
            setThread(null);
            setConfirmId(null);
        }
        try {
            const result = await send<CommentPage>(
                path +
                    (older && thread?.before
                        ? "?before=" + encodeURIComponent(thread.before)
                        : ""),
            );
            setThread(
                older && thread
                    ? { ...result, items: [...result.items, ...thread.items] }
                    : result,
            );
            setCount(result.comments);
            if (!liking) {
                setLiked(result.liked);
                setLikes(result.likes);
            }
        } catch (e) {
            fail(e, "Couldn’t load comments.");
        } finally {
            setBusy(null);
        }
    }
    async function post() {
        const body = draft.trim();
        if (!body || busy || draft.length > maxLength) return;
        setBusy("posting");
        setError("");
        try {
            // Reuse the ID on retry in case the server saved a timed-out request.
            draftId.current ??= crypto.randomUUID();
            const result = await send<CommentPage>(path, "POST", {
                id: draftId.current,
                body,
            });
            setThread(result);
            setCount(result.comments);
            setDraft("");
            draftId.current = null;
            setConfirmId(null);
        } catch (e) {
            fail(e, "Couldn’t post. Your draft is still here.");
        } finally {
            setBusy(null);
        }
    }
    async function remove(reply: Reply) {
        if (busy || !thread) return;
        setBusy("deleting");
        setError("");
        try {
            await send(path + "/" + reply.id, "DELETE");
            setThread({
                ...thread,
                items: thread.items.filter((r) => r.id !== reply.id),
            });
            setCount((n) => Math.max(0, n - 1));
            setConfirmId(null);
        } catch (e) {
            fail(e, "Couldn’t delete this comment. Try again.");
        } finally {
            setBusy(null);
        }
    }
    return (
        <div className={css.social}>
            <div className={css.actions}>
                <button
                    className={css.heart}
                    aria-label={liked ? "Unlike" : "Like"}
                    aria-pressed={liked}
                    disabled={liking || !!busy}
                    onClick={toggleLike}
                >
                    <Glyph heart filled={liked} />
                    <span>{likes || "Like"}</span>
                </button>
                <button
                    aria-expanded={open}
                    aria-controls={panel}
                    disabled={!!busy && !open}
                    onClick={() => {
                        if (!open) void load();
                        setOpen(!open);
                    }}
                >
                    <Glyph />
                    {count
                        ? count + (count === 1 ? " comment" : " comments")
                        : "Comment"}
                </button>
            </div>
            {likeError && (
                <p role="alert" className={css.error}>
                    Couldn’t save your like. Try again.
                </p>
            )}
            {open && (
                <section
                    aria-label="Comments"
                    className={css.thread}
                    id={panel}
                >
                    {busy === "opening" && (
                        <p role="status">Loading comments…</p>
                    )}
                    {error && (
                        <p role="alert" className={css.error}>
                            {error}{" "}
                            {!thread && (
                                <button onClick={() => load()}>
                                    Try again
                                </button>
                            )}
                        </p>
                    )}
                    {thread && (
                        <>
                            {thread.before && (
                                <button
                                    className={css.older}
                                    disabled={!!busy}
                                    onClick={() => load(true)}
                                >
                                    {busy === "older"
                                        ? "Loading…"
                                        : "Show earlier comments"}
                                </button>
                            )}
                            <ol>
                                {thread.items.map((r) => (
                                    <li key={r.id}>
                                        <Link
                                            prefetch={false}
                                            href={
                                                "/profile/" +
                                                encodeURIComponent(r.handle)
                                            }
                                            className={css.author}
                                        >
                                            <Avatar
                                                imageUrl={r.avatar}
                                                name={r.handle}
                                                seed={r.handle}
                                                size={30}
                                            />
                                            <strong>{r.handle}</strong>
                                        </Link>
                                        <time
                                            dateTime={r.at}
                                            title={new Date(r.at).toUTCString()}
                                        >
                                            {new Date(r.at).toLocaleDateString(
                                                "en-GB",
                                                {
                                                    month: "short",
                                                    day: "numeric",
                                                    timeZone: "UTC",
                                                },
                                            )}
                                        </time>
                                        <p>{r.body}</p>
                                        {r.canDelete &&
                                            (confirmId === r.id ? (
                                                <div className={css.confirm}>
                                                    Delete comment?
                                                    <button
                                                        disabled={!!busy}
                                                        onClick={() =>
                                                            remove(r)
                                                        }
                                                    >
                                                        Delete
                                                    </button>
                                                    <button
                                                        disabled={!!busy}
                                                        onClick={() =>
                                                            setConfirmId(null)
                                                        }
                                                    >
                                                        Cancel
                                                    </button>
                                                </div>
                                            ) : (
                                                <button
                                                    className={css.remove}
                                                    onClick={() =>
                                                        setConfirmId(r.id)
                                                    }
                                                >
                                                    Delete comment
                                                </button>
                                            ))}
                                    </li>
                                ))}
                            </ol>
                            <form
                                onSubmit={(e) => {
                                    e.preventDefault();
                                    void post();
                                }}
                            >
                                <textarea
                                    aria-label="Add a comment"
                                    rows={2}
                                    placeholder={
                                        count
                                            ? "Add a comment…"
                                            : "Write the first comment…"
                                    }
                                    maxLength={maxLength}
                                    value={draft}
                                    disabled={busy === "posting"}
                                    onChange={(e) => {
                                        draftId.current = null;
                                        setDraft(e.target.value);
                                    }}
                                    onKeyDown={(e) => {
                                        if (
                                            e.key === "Enter" &&
                                            (e.metaKey || e.ctrlKey) &&
                                            !e.nativeEvent.isComposing
                                        ) {
                                            e.preventDefault();
                                            void post();
                                        }
                                    }}
                                />
                                <div className={css.tools}>
                                    <small>
                                        {thread.privateAuthor
                                            ? "Visible to you, the post author and your followers with access."
                                            : thread.privatePost
                                              ? "Visible to people who can see this private post."
                                              : "Visible to anyone who can see this post."}
                                    </small>
                                    {draft.length > 800 && (
                                        <span>{maxLength - draft.length}</span>
                                    )}
                                    <Button
                                        type="submit"
                                        disabled={!!busy || !draft.trim()}
                                    >
                                        {busy === "posting"
                                            ? "Posting…"
                                            : "Post"}
                                    </Button>
                                </div>
                            </form>
                        </>
                    )}
                </section>
            )}
        </div>
    );
}

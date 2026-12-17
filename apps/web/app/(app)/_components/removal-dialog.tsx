"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "../release-groups/[mbid]/album-primitives";
import { request } from "../release-groups/[mbid]/album-client";
import css from "../release-groups/[mbid]/album.module.css";

type Impact = {
    likes: number;
    comments: number;
    version: string;
    listen: boolean;
};
export function RemovalDialog({
    kind,
    id,
    title,
    close,
    done,
}: {
    kind: "activity" | "reviews";
    id: string;
    title: string;
    close: () => void;
    done: (hidden: boolean) => void;
}) {
    const review = kind === "reviews";
    const path = "users/me/" + kind + "/" + id;
    const [impact, setImpact] = useState<Impact | null>(null);
    const [deleting, setDeleting] = useState(review);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [retry, setRetry] = useState(0);
    const router = useRouter();
    useEffect(() => {
        const c = new AbortController();
        void request<Impact>(path + "/removal", "GET", undefined, c.signal)
            .then((result) => {
                if (!c.signal.aborted) setImpact(result);
            })
            .catch(() => {
                if (!c.signal.aborted)
                    setError(
                        "Couldn’t load the conversation. Please try again.",
                    );
            });
        return () => c.abort();
    }, [path, retry]);
    async function act(hide: boolean) {
        if (busy || !impact) return;
        setBusy(true);
        setError("");
        try {
            if (hide) await request(path, "PATCH", { hidden: true });
            else await request(path + "?confirm=" + impact.version, "DELETE");
            done(hide);
            router.refresh();
        } catch (e) {
            if (e instanceof Error && e.message.includes("409")) {
                setImpact(null);
                setRetry((v) => v + 1);
                setError(
                    "The conversation changed. Check the latest counts before deleting.",
                );
            } else setError("Couldn’t update this item. Please try again.");
            setBusy(false);
        }
    }
    const label = review
        ? "Delete review"
        : deleting
          ? "Delete activity"
          : "Manage activity";
    return (
        <Modal label={label} close={close} busy={busy}>
            <h2>
                {label}
                {deleting ? "?" : ""}
            </h2>
            <p className="wrap-anywhere">
                <strong>{title}</strong>
            </p>
            {!deleting ? (
                <p>
                    Hiding removes this entry from your profile only. Your feed
                    post, listening history and conversation stay intact.
                </p>
            ) : (
                <p>
                    {review
                        ? "Your current album rating will stay. If this is your main review, an earlier review will take its place if available."
                        : "Your album rating, library status and reviews will stay."}{" "}
                    {impact?.listen &&
                        "This also removes the entry from listening history."}
                </p>
            )}
            {impact ? (
                <p>
                    {deleting
                        ? "This permanently removes the post and all its reactions"
                        : "On this post"}{" "}
                    ·{" "}
                    <strong>
                        {impact.likes} {impact.likes === 1 ? "like" : "likes"}{" "}
                        and {impact.comments}{" "}
                        {impact.comments === 1 ? "comment" : "comments"}
                    </strong>
                    . {deleting && "This can’t be undone."}
                </p>
            ) : (
                !error && <p role="status">Checking reactions…</p>
            )}
            {error && <p role="alert">{error}</p>}
            <div className={css.formButtons} style={{ flexWrap: "wrap" }}>
                <button className={css.quiet} disabled={busy} onClick={close}>
                    Cancel
                </button>
                {!impact && error && (
                    <button
                        onClick={() => {
                            setError("");
                            setRetry((v) => v + 1);
                        }}
                    >
                        Retry
                    </button>
                )}
                {impact &&
                    (deleting ? (
                        <button
                            disabled={busy}
                            className={css.danger}
                            onClick={() => act(false)}
                        >
                            {busy ? "Deleting…" : label}
                        </button>
                    ) : (
                        <>
                            <button
                                disabled={busy}
                                className={css.quiet}
                                style={{ color: "#ffa6a1" }}
                                onClick={() => setDeleting(true)}
                            >
                                Delete…
                            </button>
                            <button
                                className={css.primary}
                                disabled={busy}
                                onClick={() => act(true)}
                            >
                                Hide from profile
                            </button>
                        </>
                    ))}
            </div>
        </Modal>
    );
}

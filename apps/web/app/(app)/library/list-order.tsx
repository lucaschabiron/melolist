"use client";

import { useState } from "react";
import { Modal } from "../albums/[mbid]/album-primitives";
import { request } from "../albums/[mbid]/album-client";
import type { List } from "./actions";
import css from "./actions.module.css";

function pair(items: List["items"], index: number) {
    return items[index - 1]?.mbid + "/" + items[index]!.mbid;
}

export function ListOrder({
    list,
    audience,
    close,
    saved,
}: {
    list: List;
    audience: string;
    close: () => void;
    saved: (items: List["items"]) => void;
}) {
    const [items, setItems] = useState(list.items);
    const [notes, setNotes] = useState<Record<string, string>>(() =>
        Object.fromEntries(
            items.map((item, i) => [pair(items, i), item.transition ?? ""]),
        ),
    );
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [status, setStatus] = useState("");
    const steps = items.map((item, i) => ({
        mbid: item.mbid,
        transition: i ? (notes[pair(items, i)] ?? "").trim() : "",
    }));
    const changed = steps.some(
        (s, i) =>
            s.mbid !== list.items[i]!.mbid ||
            s.transition !== (list.items[i]!.transition ?? ""),
    );
    const active = new Set(items.map((_, i) => pair(items, i)));
    const lost = Object.entries(notes).some(
        ([key, text]) => text.trim() && !active.has(key),
    );
    function dismiss() {
        if (
            !busy &&
            ((!changed && !lost) ||
                window.confirm("Discard your changes to this list?"))
        )
            close();
    }
    function move(index: number, by: number) {
        const next = items.slice();
        const item = next.splice(index, 1)[0]!;
        next.splice(index + by, 0, item);
        setItems(next);
        setStatus(`${item.title} is now number ${index + by + 1}.`);
    }
    async function save() {
        if (
            lost &&
            !window.confirm(
                "Saving this order removes notes between albums that are no longer next to each other. Continue?",
            )
        )
            return;
        setBusy(true);
        setError("");
        try {
            await request(`users/me/lists/${list.id}/order`, "PUT", { steps });
            saved(
                items.map((item, i) => ({
                    ...item,
                    transition: steps[i]!.transition || null,
                })),
            );
        } catch (e) {
            setBusy(false);
            setError(
                e instanceof Error && e.message.includes("409")
                    ? "This list changed. Copy your notes before reloading the list."
                    : "Couldn’t save your list. Try again.",
            );
        }
    }

    return (
        <Modal label="Order and transitions" busy={busy} close={dismiss}>
            <div className={css.order}>
                <h2>{list.name}</h2>
                <p>
                    {audience}. Arrange the albums, then add a short sentence
                    between each pair.
                </p>
                <span className="sr-only" role="status">
                    {status}
                </span>
                <ol>
                    {items.map((item, i) => {
                        const key = pair(items, i);
                        return (
                            <li key={item.mbid}>
                                {i > 0 && (
                                    <label>
                                        What connects {items[i - 1]!.title} to{" "}
                                        {item.title}?
                                        <textarea
                                            rows={2}
                                            maxLength={180}
                                            value={notes[key] ?? ""}
                                            placeholder="Optional transition"
                                            disabled={busy}
                                            onChange={(e) =>
                                                setNotes({
                                                    ...notes,
                                                    [key]: e.target.value,
                                                })
                                            }
                                        />
                                    </label>
                                )}
                                <div>
                                    <span>
                                        <strong>
                                            {i + 1}. {item.title}
                                        </strong>
                                        <small>{item.artist}</small>
                                    </span>
                                    <button
                                        disabled={busy || !i}
                                        aria-label={
                                            "Move " + item.title + " up"
                                        }
                                        onClick={() => move(i, -1)}
                                    >
                                        ↑
                                    </button>
                                    <button
                                        disabled={
                                            busy || i === items.length - 1
                                        }
                                        aria-label={
                                            "Move " + item.title + " down"
                                        }
                                        onClick={() => move(i, 1)}
                                    >
                                        ↓
                                    </button>
                                </div>
                            </li>
                        );
                    })}
                </ol>
                {error && <p role="alert">{error}</p>}
                <footer>
                    <button disabled={busy} onClick={dismiss}>
                        Cancel
                    </button>
                    <button
                        className={css.save}
                        disabled={busy || !changed}
                        onClick={save}
                    >
                        Save list
                    </button>
                </footer>
            </div>
        </Modal>
    );
}

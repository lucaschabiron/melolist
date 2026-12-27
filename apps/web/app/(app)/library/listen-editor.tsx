"use client";
import { useConfirmation } from "../../_ui/confirmation";
import { today } from "../../lib/display-date";
import { Button } from "../../_ui/controls";
import { DialogForm, Modal } from "../../_ui/dialog";
import { Icon } from "../../_ui/icons";

import Link from "next/link";
import { useState } from "react";

import { request } from "../albums/[mbid]/album-client";
import { diaryLink, type Listen } from "./library-data";

import css from "./library.module.css";

export type SavedListen = {
    id: string;
    title: string;
    mbid: string;
    rating?: number | null;
    date?: string;
};

export function listenConfirmation({
    date,
    rating,
}: Pick<SavedListen, "date" | "rating">) {
    const score = rating != null ? "Rated " + rating.toFixed(1) + " · " : "";
    const when = date
        ? " for " +
          new Date(date + "T12:00:00Z").toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
              timeZone: "UTC",
          })
        : "";
    return score + "Listen logged" + when;
}

export function ListenSaved({
    entry,
    dismiss,
    refresh,
}: {
    entry: SavedListen;
    dismiss: () => void;
    refresh?: () => void;
}) {
    const [open, setOpen] = useState(false);
    const [added, setAdded] = useState(false);
    return (
        <div className={css.receipt}>
            <span role="status">
                {added ? "Private note saved" : listenConfirmation(entry)} ·{" "}
                {entry.title}
            </span>
            {!added && (
                <button onClick={() => setOpen(true)}>Add private note</button>
            )}
            <Link href={diaryLink(entry.mbid)}>View diary →</Link>
            <button aria-label="Dismiss confirmation" onClick={dismiss}>
                <Icon name="x" size={16} />
            </button>
            {open && (
                <ListenEditor
                    entry={entry}
                    close={() => setOpen(false)}
                    saved={() => {
                        setAdded(true);
                        setOpen(false);
                        refresh?.();
                    }}
                />
            )}
        </div>
    );
}

export function ListenEditor({
    entry,
    close,
    saved,
    focusNote = false,
}: {
    focusNote?: boolean;
    entry: Pick<Listen, "id" | "title"> & Partial<Pick<Listen, "at" | "note">>;
    close: () => void;
    saved: (change: { date?: string | null; note?: string | null }) => void;
}) {
    const original = entry.at?.slice(0, 10);
    const [date, setDate] = useState(original);
    const [note, setNote] = useState(entry.note ?? "");
    const [busy, setBusy] = useState(false);
    const [remove, setRemove] = useState(false);
    const [failed, setFailed] = useState(false);
    const changed = date !== original || note.trim() !== (entry.note ?? "");
    const { ask, confirmation } = useConfirmation();
    function dismiss() {
        if (busy) return;
        if (!changed) return close();
        ask({
            title: "Discard listen changes?",
            message:
                "Your edits to the listen date or private note will be lost.",
            cancel: "Keep editing",
            confirm: "Discard changes",
            onConfirm: close,
        });
    }
    async function save() {
        if (busy || (!remove && !changed)) return;
        setBusy(true);
        setFailed(false);
        try {
            const change: { date?: string | null; note?: string | null } =
                remove
                    ? { date: null }
                    : {
                          ...(date !== original ? { date } : {}),
                          ...(note.trim() !== (entry.note ?? "")
                              ? { note: note.trim() || null }
                              : {}),
                      };
            await request("users/me/diary/" + entry.id, "PATCH", change);
            saved(change);
        } catch {
            setFailed(true);
            setBusy(false);
        }
    }
    return (
        <Modal
            label={original ? "Edit listen" : "Private note"}
            close={dismiss}
            busy={busy}
        >
            {confirmation}
            <DialogForm
                busy={busy}
                onSave={save}
                error={
                    failed
                        ? "Couldn’t update your diary. Try again."
                        : undefined
                }
                actions={
                    <>
                        {original ? (
                            <Button
                                tone={remove ? "secondary" : "quiet"}
                                disabled={busy}
                                onClick={() => setRemove(!remove)}
                            >
                                {remove ? "Back" : "Remove…"}
                            </Button>
                        ) : (
                            <Button
                                tone="secondary"
                                disabled={busy}
                                onClick={dismiss}
                            >
                                Cancel
                            </Button>
                        )}
                        <Button
                            type="submit"
                            tone={remove ? "danger" : "primary"}
                            disabled={busy || (!remove && !changed)}
                        >
                            {remove
                                ? "Remove listen"
                                : !original
                                  ? "Save private note"
                                  : note.trim() === (entry.note ?? "")
                                    ? "Save date"
                                    : "Save changes"}
                        </Button>
                    </>
                }
            >
                <h2>{original ? "Edit listen" : "Private note"}</h2>
                <p>{entry.title}</p>
                {remove ? (
                    <p>
                        Remove this listen and its private note? Your rating,
                        reviews and social posts stay as they are.
                    </p>
                ) : (
                    <>
                        {original && (
                            <label>
                                Listen date
                                <input
                                    type="date"
                                    name="listenedAt"
                                    className="ui-field"
                                    disabled={busy}
                                    required
                                    value={date}
                                    max={today()}
                                    onChange={(e) => setDate(e.target.value)}
                                />
                            </label>
                        )}
                        <label>
                            Private note (optional)
                            <textarea
                                data-initial-focus={
                                    !original || focusNote || undefined
                                }
                                name="note"
                                className="ui-field"
                                rows={3}
                                maxLength={280}
                                disabled={busy}
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                            />
                        </label>
                        <small className="text-muted">
                            {note.length}/280 · Only you can see your note. The
                            listen may appear in a feed.
                        </small>
                        {entry.note && note && (
                            <button
                                className={css.textLink}
                                type="button"
                                disabled={busy}
                                onClick={() => setNote("")}
                            >
                                Clear note
                            </button>
                        )}
                    </>
                )}
            </DialogForm>
        </Modal>
    );
}

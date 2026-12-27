"use client";
import { useConfirmation } from "../../_ui/confirmation";
import { Button } from "../../_ui/controls";
import { today } from "../../lib/display-date";
import { parseRating } from "../../lib/ratings";
import {
    RatingEditor,
    ListenDate,
    RatingVisibility,
    Score,
} from "../../_ui/rating";
import { Glyph, Icon, StatusGlyph } from "../../_ui/icons";
import { DialogForm, Modal } from "../../_ui/dialog";
import { trackAction } from "../../lib/analytics";
import { useEffect, useRef, useState } from "react";

import { Share } from "../albums/[mbid]/album-primitives";
import { getAlbum } from "../albums/[mbid]/album-client";
import { editionDetails, type Edition } from "../albums/[mbid]/album-data";
import type { Flags, LibraryUpdate } from "../albums/[mbid]/album-data";
import css from "./actions.module.css";

export const formats = {
    vinyl: "Vinyl",
    cd: "CD",
    cassette: "Cassette",
    digital: "Digital",
    other: "Other / unspecified",
};
export function copiesText(copies: Record<string, number> = {}) {
    return Object.entries(formats)
        .filter(([id]) => copies[id])
        .map(
            ([id, label]) =>
                (id === "other" ? "Other" : label) +
                (copies[id]! > 1 ? " ×" + copies[id] : ""),
        )
        .join(" · ");
}

function PhysicalEditions({
    album,
    editions,
    copies,
    assigned,
    change,
}: {
    album: string;
    editions?: Edition[];
    copies: Record<string, number>;
    assigned: Record<string, string[]>;
    change: (editions: Record<string, string[]>) => void;
}) {
    const [open, setOpen] = useState(false);
    const [options, setOptions] = useState(editions);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        if (!open || options) return;
        const ctl = new AbortController();
        getAlbum(album, null, ctl.signal)
            .then((result) => {
                if (!ctl.signal.aborted) setOptions(result?.editions ?? []);
            })
            .catch(() => {
                if (!ctl.signal.aborted) setFailed(true);
            });
        return () => ctl.abort();
    }, [album, open, options]);
    const physical = (["vinyl", "cd", "cassette"] as const).filter(
        (k) => copies[k],
    );
    if (!physical.length) return null;
    return (
        <details
            className={css.editionCopies}
            onToggle={(e) => {
                setFailed(false);
                setOpen(e.currentTarget.open);
            }}
        >
            <summary>Physical editions (optional)</summary>
            <p>
                These details are private. Changing the tracklist leaves your
                copies alone.
            </p>
            {failed ? (
                <p role="alert">Couldn’t load editions. Reopen to retry.</p>
            ) : !options ? (
                <p role="status">Loading editions…</p>
            ) : !options.length && !Object.keys(assigned).length ? (
                <p>No editions available for this album.</p>
            ) : (
                open &&
                physical.map((format) => {
                    const ids = assigned[format] ?? [];
                    const mediumPattern = new RegExp(`\\b${format}\\b`, "i");
                    const sortedOptions = [...options].sort(
                        (a, b) =>
                            Number(b.formats.some((f) => mediumPattern.test(f))) -
                            Number(a.formats.some((f) => mediumPattern.test(f))),
                    );
                    // Offer one unassigned copy at a time, even in a large collection.
                    const slots =
                        ids.length < copies[format]! ? [...ids, ""] : ids;
                    return slots.map((id, i) => (
                        <label key={format + i}>
                            {formats[format]} copy {i + 1}
                            <select
                                className="ui-field"
                                value={id}
                                onChange={(e) => {
                                    const next = ids.slice();
                                    if (e.target.value)
                                        next[i] = e.target.value;
                                    else next.splice(i, 1);
                                    change({ ...assigned, [format]: next });
                                }}
                            >
                                <option value="">Edition unspecified</option>
                                {id && !options.some((o) => o.id === id) && (
                                    <option value={id}>
                                        Unavailable edition
                                    </option>
                                )}
                                {sortedOptions.map(
                                    (e) =>
                                        e.id && (
                                            <option key={e.id} value={e.id}>
                                                {editionDetails(e)} · {e.title}{" "}
                                                · {e.trackCount}{" "}
                                                {e.trackCount === 1
                                                    ? "track"
                                                    : "tracks"}{" "}
                                                ·{" "}
                                                {(
                                                    e.musicbrainzId ?? e.id
                                                ).slice(-8)}
                                            </option>
                                        ),
                                )}
                            </select>
                        </label>
                    ));
                })
            )}
        </details>
    );
}

export type Action = "menu" | "listen" | "copies" | "rate" | "archive";
export function AlbumActions({
    initial = "menu",
    albumPage = false,
    selectedEdition,
    editions,
    hasReviewOrDiaryEntry = false,
    title,
    mbid,
    item,
    save,
    close,
}: {
    initial?: Action;
    albumPage?: boolean;
    selectedEdition?: string;
    editions?: Edition[];
    hasReviewOrDiaryEntry?: boolean;
    title: string;
    mbid: string;
    item: Partial<Flags> | null;
    save: (fields: LibraryUpdate, message: string) => Promise<void>;
    close: () => void;
}) {
    const [mode, setMode] = useState(initial),
        [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    const started = useRef(false);
    useEffect(() => {
        if (mode === "listen" && !started.current) {
            started.current = true;
            trackAction("listen-started");
        }
        if (mode !== "listen") started.current = false;
    }, [mode]);
    const locked =
        !!item?.heard && (hasReviewOrDiaryEntry || item.rating != null);
    const [day, setDay] = useState(today),
        [id] = useState(() => crypto.randomUUID());
    const [ratingDraft, setRatingDraft] = useState<string | null>(null);
    const [copies, setCopies] = useState<Record<string, number>>(() =>
        Object.fromEntries(
            Object.keys(formats).map((k) => [k, item?.copies?.[k] ?? 0]),
        ),
    );
    const [assigned, setAssigned] = useState(item?.copyEditions ?? {});
    const { ask, confirmation } = useConfirmation();
    function removeCopy(format: string) {
        const ids = assigned[format];
        const decrement = () =>
            setCopies({ ...copies, [format]: copies[format]! - 1 });
        if (!ids?.length || ids.length !== copies[format]) return decrement();
        ask({
            title: "Remove this copy?",
            message:
                "Removing the last " +
                (format === "cd" ? "CD" : format) +
                " copy also removes its saved edition. Your library only changes when you save.",
            cancel: "Keep copy",
            confirm: "Remove copy",
            onConfirm: () => {
                setAssigned({ ...assigned, [format]: ids.slice(0, -1) });
                decrement();
            },
        });
    }
    async function commit(fields: LibraryUpdate, message: string) {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            await save(fields, message);
            close();
        } catch (e) {
            setBusy(false);
            setError(
                e instanceof Error && e.message.includes("409")
                    ? fields.copyEditions
                        ? "Check that your editions still belong to this album and fit the copy counts."
                        : "This album has a rating, review or diary entry. Archive it to keep your history."
                    : "Couldn’t save. Please try again.",
            );
        }
    }
    if (mode === "listen") {
        const rating = ratingDraft === null ? null : parseRating(ratingDraft);
        const invalid =
            !day || day > today() || (ratingDraft !== null && rating === null);
        return (
            <Modal label="Log a listen" close={close} busy={busy}>
                <DialogForm
                    busy={busy}
                    error={error}
                    onSave={() => {
                        if (!invalid)
                            return commit(
                                {
                                    listenedAt: day,
                                    logId: id,
                                    ...(rating !== null ? { rating } : {}),
                                },
                                "Listen logged",
                            );
                    }}
                    actions={
                        <>
                            <Button
                                tone="quiet"
                                disabled={busy}
                                onClick={close}
                            >
                                Cancel
                            </Button>
                            <Button type="submit" disabled={busy || invalid}>
                                {busy
                                    ? "Saving…"
                                    : ratingDraft !== null
                                      ? "Save rating and listen"
                                      : "Save listen"}
                            </Button>
                        </>
                    }
                >
                    <h2>Log a listen</h2>
                    <p>{title}</p>
                    <ListenDate date={day} change={setDay} />
                    <label className={css.rateChoice}>
                        <input
                            type="checkbox"
                            checked={ratingDraft !== null}
                            onChange={(e) =>
                                setRatingDraft(
                                    e.target.checked
                                        ? (item?.rating?.toFixed(1) ?? "")
                                        : null,
                                )
                            }
                        />
                        {item?.rating == null
                            ? "Add a rating"
                            : "Update my rating"}
                    </label>
                    {ratingDraft !== null && (
                        <Score draft={ratingDraft} setDraft={setRatingDraft} />
                    )}
                    <RatingVisibility listenOnly={ratingDraft === null} />
                </DialogForm>
            </Modal>
        );
    }
    if (mode === "rate")
        return (
            <RatingEditor
                diary
                title={title}
                initial={item?.rating ?? null}
                save={(rating, listenedAt, logId) =>
                    save(
                        { rating, listenedAt, logId },
                        listenedAt ? "Listen logged" : "Rating updated",
                    )
                }
                close={close}
            />
        );
    const hasShelf =
        item?.heard || item?.favorite || item?.wanted || item?.owned;
    const label = {
        menu: "Manage album",
        copies: "Your collection",
        archive: "Archive this album?",
    }[mode];
    return (
        <Modal label={label} close={close} busy={busy}>
            <h2>{label}</h2>
            {confirmation}
            <p>{title}</p>
            {albumPage && mode === "menu" && !item?.archived && (
                <p>
                    You can also log a listen or rate this album on its page.{" "}
                    {selectedEdition &&
                        "Use the edition link to share this tracklist."}
                </p>
            )}
            <fieldset className={css.controls} disabled={busy}>
                {mode === "menu" &&
                    (item?.archived ? (
                        <Button
                            onClick={() =>
                                commit(
                                    {
                                        archived: false,
                                        ...(!hasShelf ? { wanted: true } : {}),
                                    },
                                    "Restored",
                                )
                            }
                        >
                            {hasShelf
                                ? "Restore to library"
                                : "Move to Want to listen"}
                        </Button>
                    ) : (
                        <>
                            <button onClick={() => setMode("listen")}>
                                <Glyph name="headphones" /> Log a listen
                            </button>
                            <button onClick={() => setMode("rate")}>
                                <Glyph name="star" />{" "}
                                {item?.rating == null
                                    ? "Rate album"
                                    : "Your rating"}{" "}
                                {item?.rating != null && (
                                    <strong>{item.rating.toFixed(1)}</strong>
                                )}
                            </button>
                            <button onClick={() => setMode("copies")}>
                                <Glyph name="album" />
                                Collection{" "}
                                <small>{copiesText(item?.copies)}</small>
                            </button>
                            <button
                                disabled={locked}
                                aria-pressed={!!item?.heard}
                                onClick={() =>
                                    commit(
                                        { heard: !item?.heard },
                                        item?.heard
                                            ? "Listening status removed"
                                            : "Marked as listened",
                                    )
                                }
                            >
                                <StatusGlyph kind="listened" />
                                {item?.heard ? "Listened" : "Mark as listened"}
                                {item?.heard && <Icon name="check" />}
                            </button>
                            {locked ? (
                                <p>
                                    This album has a rating, review or diary
                                    entry. Archive it to keep your history.
                                </p>
                            ) : (
                                !item?.heard && (
                                    <p>
                                        Marking as listened adds the album
                                        without a diary date.
                                    </p>
                                )
                            )}
                            {(!albumPage || item?.heard) && (
                                <button
                                    aria-pressed={!!item?.wanted}
                                    onClick={() =>
                                        commit(
                                            { wanted: !item?.wanted },
                                            item?.wanted
                                                ? "Removed from Want to listen"
                                                : "Saved to Want to listen",
                                        )
                                    }
                                >
                                    <StatusGlyph kind="backlog" />
                                    Want to listen
                                    {item?.wanted && <Icon name="check" />}
                                </button>
                            )}
                            {!albumPage && (
                                <>
                                    <button
                                        aria-pressed={!!item?.favorite}
                                        onClick={() =>
                                            commit(
                                                { favorite: !item?.favorite },
                                                "Favorites updated",
                                            )
                                        }
                                    >
                                        <StatusGlyph
                                            kind="loved"
                                            filled={!!item?.favorite}
                                        />
                                        Favorite
                                        {item?.favorite && (
                                            <Icon name="check" />
                                        )}
                                    </button>
                                </>
                            )}
                            {albumPage && (
                                <>
                                    <Share album={mbid} />
                                    {selectedEdition && (
                                        <Share
                                            album={mbid}
                                            edition={selectedEdition}
                                        />
                                    )}
                                </>
                            )}
                            {hasShelf && (
                                <button onClick={() => setMode("archive")}>
                                    Archive album…
                                </button>
                            )}
                        </>
                    ))}
                {mode === "copies" && (
                    <>
                        <p>
                            Private to you. Owning a copy doesn’t count as a
                            listen.
                        </p>
                        {Object.entries(formats).map(([k, label]) => (
                            <div className={css.step} key={k}>
                                <strong>{label}</strong>
                                <button
                                    disabled={!copies[k]}
                                    aria-label={"Remove " + label}
                                    onClick={() => removeCopy(k)}
                                >
                                    −
                                </button>
                                <span>{copies[k]}</span>
                                <button
                                    aria-label={"Add " + label}
                                    disabled={copies[k]! >= 999}
                                    onClick={() =>
                                        setCopies({
                                            ...copies,
                                            [k]: copies[k]! + 1,
                                        })
                                    }
                                >
                                    +
                                </button>
                            </div>
                        ))}
                        <PhysicalEditions
                            album={mbid}
                            editions={editions}
                            copies={copies}
                            assigned={assigned}
                            change={setAssigned}
                        />
                        <div className="ui-actions">
                            <Button tone="quiet" onClick={close}>
                                Cancel
                            </Button>
                            <Button
                                onClick={() =>
                                    commit(
                                        { copies, copyEditions: assigned },
                                        "Collection updated",
                                    )
                                }
                            >
                                Save collection
                            </Button>
                        </div>
                    </>
                )}
                {mode === "archive" && (
                    <>
                        <p>
                            Hide this album from your active library and profile
                            album list. Your ratings, reviews, diary, copies and
                            posts stay intact. Restore it from the archive at
                            any time.
                        </p>
                        <div className="ui-actions">
                            <Button tone="quiet" onClick={close}>
                                Cancel
                            </Button>
                            <Button
                                onClick={() =>
                                    commit({ archived: true }, "Album archived")
                                }
                            >
                                Archive
                            </Button>
                        </div>
                    </>
                )}
            </fieldset>
            {error && <p role="alert">{error}</p>}
        </Modal>
    );
}

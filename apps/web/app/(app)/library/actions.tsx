"use client";
import { trackAction } from "../../lib/umami";
import { useEffect, useRef, useState } from "react";
import { Icon, StatusGlyph } from "../_components/primitives";
import {
    Modal,
    Glyph,
    RatingEditor,
    Share,
    today,
} from "../albums/[mbid]/album-primitives";
import { getAlbum, request } from "../albums/[mbid]/album-client";
import { editionDetails, type Edition } from "../albums/[mbid]/album-data";
import type { Flags, LibraryUpdate } from "../albums/[mbid]/album-data";
import Link from "next/link";
import { CoverArt } from "../_components/primitives";
import { ListOrder } from "./list-order";
import { art } from "./library-data";
import type { RecordInfo } from "./library-data";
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
export type List = {
    published: boolean;
    canPublish: boolean;
    id: string;
    name: string;
    items: (RecordInfo & { mbid: string; transition: string | null })[];
};
export function Lists({
    album,
    close,
}: {
    album?: string;
    close?: () => void;
}) {
    const [lists, setLists] = useState<List[] | null>(null),
        [name, setName] = useState(""),
        [busy, setBusy] = useState(false),
        [error, setError] = useState(""),
        [remove, setRemove] = useState(""),
        [order, setOrder] = useState(""),
        [retry, setRetry] = useState(0);
    useEffect(() => {
        const c = new AbortController();
        void request<{ lists: List[] }>(
            "users/me/lists",
            "GET",
            undefined,
            c.signal,
        )
            .then((r) => setLists(r.lists))
            .catch(() => {
                if (!c.signal.aborted) setError("Couldn’t load your lists.");
            });
        return () => c.abort();
    }, [retry]);
    async function edit(
        id?: string,
        mbid?: string,
        include = false,
        published?: boolean,
    ) {
        if (busy) return;
        if (id && mbid && !include) {
            const items = lists?.find((l) => l.id === id)?.items ?? [];
            const index = items.findIndex((item) => item.mbid === mbid);
            if (
                index >= 0 &&
                (items[index]?.transition || items[index + 1]?.transition) &&
                !window.confirm(
                    "Remove this album and the transitions that connect it to its neighbors?",
                )
            )
                return;
        }
        setBusy(true);
        setError("");
        try {
            if (!id) {
                const r = await request<{ id: string }>(
                    "users/me/lists",
                    "POST",
                    { name: name.trim() },
                );
                setName("");
                if (album) {
                    id = r.id;
                    mbid = album;
                    include = true;
                }
            }
            if (id)
                await request(
                    "users/me/lists/" + id,
                    "PATCH",
                    published !== undefined
                        ? { published }
                        : mbid
                          ? { mbid, include }
                          : { remove: true },
                );
            setRemove("");
            setLists(
                (await request<{ lists: List[] }>("users/me/lists")).lists,
            );
        } catch (e) {
            setError(
                e instanceof Error && e.message.includes("409")
                    ? "You already have a list with that name."
                    : e instanceof Error && e.message.includes("403")
                      ? "Only public profiles can publish lists."
                      : "Couldn’t update your lists. Try again.",
            );
        } finally {
            setBusy(false);
        }
    }
    return (
        <div className={css.lists}>
            <h2>{album ? "Add to a list" : "Your lists"}</h2>
            <p>
                Lists start private. Published lists and future additions are
                visible on the web when your profile is public.
            </p>
            {!album && (
                <p>
                    Connect three albums with two short notes.{" "}
                    <Link
                        className="text-action underline"
                        href="/guides/follow-a-credit"
                    >
                        Build a listening trail →
                    </Link>
                </p>
            )}
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    if (name.trim()) void edit();
                }}
            >
                <input
                    aria-label="List name"
                    placeholder="New list name"
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                />
                <button className={css.save} disabled={busy || !name.trim()}>
                    {album ? "Create & add" : "Create list"}
                </button>
            </form>
            {error && (
                <p role="alert">
                    {error}{" "}
                    <button
                        onClick={() => {
                            setError("");
                            setRetry((n) => n + 1);
                        }}
                    >
                        Reload
                    </button>
                </p>
            )}
            {!lists && !error && <p role="status">Loading lists…</p>}
            {lists?.map((l) => {
                const selected = l.items.some((i) => i.mbid === album);
                const audience = !l.published
                    ? "Private · Only you"
                    : l.canPublish
                      ? "Public on the web"
                      : "Published · Hidden while your profile is private";
                return album ? (
                    <button
                        key={l.id}
                        className={css.option}
                        aria-pressed={selected}
                        disabled={busy}
                        onClick={() => edit(l.id, album, !selected)}
                    >
                        <span>
                            {l.name}
                            <small>{audience}</small>
                        </span>
                        <Icon name={selected ? "check" : "plus"} />
                    </button>
                ) : (
                    <section key={l.id}>
                        <div className={css.line}>
                            <div className={css.listTitle}>
                                <h3>
                                    {l.name} · {l.items.length}
                                </h3>
                                <small>{audience}</small>
                                {!l.published && (
                                    <small>
                                        {l.canPublish
                                            ? "Publishing makes these albums, transition notes and future additions visible to anyone on the web."
                                            : "Only public profiles can publish lists."}
                                    </small>
                                )}
                            </div>
                            {l.items.length > 1 && (
                                <button
                                    disabled={busy}
                                    onClick={() => setOrder(l.id)}
                                >
                                    Order &amp; notes
                                </button>
                            )}
                            <button
                                disabled={
                                    busy ||
                                    (!l.published &&
                                        (!l.canPublish || !l.items.length))
                                }
                                onClick={() => {
                                    if (
                                        l.published ||
                                        window.confirm(
                                            "Publish this list, its albums and transition notes on the web? Anyone can read it while your profile is public.",
                                        )
                                    )
                                        void edit(
                                            l.id,
                                            undefined,
                                            false,
                                            !l.published,
                                        );
                                }}
                            >
                                {l.published ? "Make private" : "Publish"}
                            </button>
                            {l.published &&
                                l.canPublish &&
                                l.items.length > 0 && (
                                    <Link href={"/list/" + l.id}>View →</Link>
                                )}
                            {remove !== l.id ? (
                                <button onClick={() => setRemove(l.id)}>
                                    Delete list…
                                </button>
                            ) : (
                                <div>
                                    <button onClick={() => setRemove("")}>
                                        Cancel
                                    </button>{" "}
                                    <button
                                        disabled={busy}
                                        onClick={() => edit(l.id)}
                                    >
                                        Confirm deletion
                                    </button>
                                </div>
                            )}
                        </div>
                        {order === l.id && (
                            <ListOrder
                                list={l}
                                audience={audience}
                                close={() => setOrder("")}
                                saved={(items) => {
                                    setLists(
                                        lists.map((other) =>
                                            other.id === l.id
                                                ? { ...l, items }
                                                : other,
                                        ),
                                    );
                                    setOrder("");
                                }}
                            />
                        )}
                        {!l.items.length && (
                            <p>
                                Choose “Add to a list” under More on an album
                                page to get started.
                            </p>
                        )}
                        {l.items.map((i) => (
                            <div key={i.mbid}>
                                {i.transition && (
                                    <p className={css.transition}>
                                        {i.transition}
                                    </p>
                                )}
                                <div className={css.line}>
                                    <Link href={"/albums/" + i.mbid}>
                                        <CoverArt
                                            alt=""
                                            src={art(i)}
                                            title={i.title}
                                            seed={i.mbid!}
                                            size={48}
                                        />
                                        <div>
                                            <strong>{i.title}</strong>
                                            <small>{i.artist}</small>
                                        </div>
                                    </Link>
                                    <button
                                        aria-label={
                                            "Remove " + i.title + " from list"
                                        }
                                        disabled={busy}
                                        onClick={() => edit(l.id, i.mbid!)}
                                    >
                                        <Icon name="x" />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </section>
                );
            })}
            {close && (
                <footer>
                    <button className={css.save} onClick={close}>
                        Done
                    </button>
                </footer>
            )}
        </div>
    );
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
                    // Offer one unassigned copy at a time, even in a large collection.
                    const slots =
                        ids.length < copies[format]! ? [...ids, ""] : ids;
                    return slots.map((id, i) => (
                        <label key={format + i}>
                            {formats[format]} copy {i + 1}
                            <select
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
                                {options.map(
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

export type Action =
    | "menu"
    | "listen"
    | "copies"
    | "rate"
    | "lists"
    | "archive";
export function AlbumActions({
    initial = "menu",
    albumPage = false,
    editions,
    hasHistory = false,
    title,
    mbid,
    item,
    save,
    close,
}: {
    initial?: Action;
    albumPage?: boolean;
    editions?: Edition[];
    hasHistory?: boolean;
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
    const locked = !!item?.heard && (hasHistory || item.rating != null);
    const [day, setDay] = useState(today),
        [id] = useState(() => crypto.randomUUID());
    const [copies, setCopies] = useState<Record<string, number>>(() =>
        Object.fromEntries(
            Object.keys(formats).map((k) => [k, item?.copies?.[k] ?? 0]),
        ),
    );
    const [assigned, setAssigned] = useState(item?.copyEditions ?? {});
    function removeCopy(format: string) {
        const ids = assigned[format];
        if (ids?.length && ids.length === copies[format]) {
            if (
                !window.confirm(
                    "Remove the last " +
                        (format === "cd" ? "CD" : format) +
                        " copy and its saved edition?",
                )
            )
                return;
            setAssigned({ ...assigned, [format]: ids.slice(0, -1) });
        }
        setCopies({ ...copies, [format]: copies[format]! - 1 });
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
    if (mode === "lists")
        return (
            <Modal label="Add to a list" close={close}>
                <Lists album={mbid} close={close} />
            </Modal>
        );
    const hasShelf =
        item?.heard || item?.favorite || item?.wanted || item?.owned;
    const label = {
        menu: "Manage album",
        copies: "Your collection",
        listen: "Log a listen",
        archive: "Archive this album?",
    }[mode];
    return (
        <Modal label={label} close={close} busy={busy}>
            <h2>{label}</h2>
            <p>{title}</p>
            <fieldset className={css.controls} disabled={busy}>
                {mode === "menu" &&
                    (item?.archived ? (
                        <button
                            className={css.save}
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
                        </button>
                    ) : (
                        <>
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
                                    <button onClick={() => setMode("rate")}>
                                        <Glyph name="star" />
                                        Your rating{" "}
                                        <strong>
                                            {item?.rating?.toFixed(1) ?? "—"}
                                        </strong>
                                    </button>
                                    <button onClick={() => setMode("listen")}>
                                        <Glyph name="headphones" />
                                        Log a listen
                                    </button>
                                </>
                            )}
                            <button onClick={() => setMode("copies")}>
                                <Glyph name="album" />
                                Collection{" "}
                                <small>{copiesText(item?.copies)}</small>
                            </button>
                            <button onClick={() => setMode("lists")}>
                                <Icon name="plus" />
                                Add to a list
                            </button>
                            {albumPage && <Share />}
                            {hasShelf && (
                                <button onClick={() => setMode("archive")}>
                                    Archive album…
                                </button>
                            )}
                        </>
                    ))}
                {mode === "listen" && (
                    <>
                        <label>
                            Listened on
                            <input
                                type="date"
                                value={day}
                                max={today()}
                                onChange={(e) => setDay(e.target.value)}
                            />
                        </label>
                        <p>
                            Adds one diary entry and marks the album as
                            listened. Your followers may see this listen in
                            their feed.
                        </p>
                        <footer>
                            <button onClick={close}>Cancel</button>
                            <button
                                className={css.save}
                                disabled={!day || day > today()}
                                onClick={() =>
                                    commit(
                                        { listenedAt: day, logId: id },
                                        "Listen logged",
                                    )
                                }
                            >
                                Save listen
                            </button>
                        </footer>
                    </>
                )}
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
                        <footer>
                            <button onClick={close}>Cancel</button>
                            <button
                                className={css.save}
                                onClick={() =>
                                    commit(
                                        { copies, copyEditions: assigned },
                                        "Collection updated",
                                    )
                                }
                            >
                                Save collection
                            </button>
                        </footer>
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
                        <footer>
                            <button onClick={close}>Cancel</button>
                            <button
                                className={css.save}
                                onClick={() =>
                                    commit({ archived: true }, "Album archived")
                                }
                            >
                                Archive
                            </button>
                        </footer>
                    </>
                )}
            </fieldset>
            {error && <p role="alert">{error}</p>}
        </Modal>
    );
}

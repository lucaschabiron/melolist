"use client";
import { MusicPreview, PreviewTracklist } from "../../../streaming/preview";
import { RatingEditor } from "../../../_ui/rating";
import { Glyph, Icon } from "../../../_ui/icons";
import { Modal } from "../../../_ui/dialog";
import { catalogKey } from "../../catalog-key";

import Link from "next/link";
import { useEffect, useState } from "react";

import {
    type AlbumData,
    type AlbumTrack,
    type Edition,
    duration,
    editionDetails,
} from "./album-data";
import { getRatings, updateTrack } from "./album-client";

import css from "./album.module.css";

function EditionPicker({
    editions,
    selected,
    change,
    close,
}: {
    editions: Edition[];
    selected?: string;
    change: (edition: string) => Promise<void>;
    close: () => void;
}) {
    const [query, setQuery] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    const key = (e: Edition) =>
        [editionDetails(e), e.title, e.trackCount].join("|");
    const counts = new Map<string, number>();
    for (const e of editions) counts.set(key(e), (counts.get(key(e)) ?? 0) + 1);
    const list = editions.filter((e) =>
        [editionDetails(e), e.country, e.title, catalogKey(e)]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
    );
    return (
        <Modal label="Choose edition" close={close} busy={busy}>
            <h2>Choose edition</h2>
            <p>
                Tracklists vary by edition. Album ratings and reviews are shared
                across editions.
            </p>
            <input
                type="search"
                name="edition"
                className="ui-field"
                aria-label="Find an edition"
                placeholder="Format, country or year"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
            />
            {error && (
                <p role="alert">This edition couldn’t load. Try again.</p>
            )}
            <div className={css.editions}>
                {list.map((e) => (
                    <button
                        type="button"
                        key={catalogKey(e)}
                        disabled={busy || !e.trackCount}
                        aria-pressed={catalogKey(e) === selected}
                        onClick={async () => {
                            if (selected === catalogKey(e)) {
                                close();
                                return;
                            }
                            setBusy(true);
                            try {
                                await change(catalogKey(e));
                                close();
                            } catch {
                                setError(true);
                                setBusy(false);
                            }
                        }}
                    >
                        <span>
                            {editionDetails(e)}
                            <small>
                                {e.title} ·{" "}
                                {e.trackCount
                                    ? `${e.trackCount} ${e.trackCount === 1 ? "track" : "tracks"}`
                                    : "No tracks"}
                                {(counts.get(key(e)) ?? 0) > 1 &&
                                    " · " + catalogKey(e).slice(0, 8)}
                            </small>
                        </span>
                        {catalogKey(e) === selected ? (
                            <Glyph name="check" />
                        ) : (
                            <Icon name="chev-right" size={15} />
                        )}
                    </button>
                ))}
                {!list.length && <p>No matching editions.</p>}
            </div>
        </Modal>
    );
}

export function Tracklist({
    data,
    switchEdition,
    reload,
    paused,
}: {
    data: AlbumData;
    switchEdition: (id: string) => Promise<void>;
    reload: () => void;
    paused: boolean;
}) {
    const [choosing, setChoosing] = useState(false);
    const [editing, setEditing] = useState<AlbumTrack | null>(null);
    const [ratings, setRatings] = useState<Record<string, number> | null>(null);
    const [broken, setBroken] = useState(false);
    const [retry, setRetry] = useState(0);
    const { media, selectedRelease: edition, editions, tracksStatus } = data;
    const id = catalogKey(data.releaseGroup);
    const artist =
        data.releaseGroup.primaryArtistCredit ||
        data.artist?.name ||
        "Unknown artist";
    const hasTracks = media.some((m) => m.tracks.length > 0);
    const waiting = tracksStatus === "pending" || tracksStatus === "seeding";
    const version = edition ? catalogKey(edition) : undefined;
    useEffect(() => {
        if (!hasTracks) return;
        const ctl = new AbortController();
        setBroken(false);
        setRatings(null);
        void getRatings(id, ctl.signal)
            .then((result) => {
                if (!ctl.signal.aborted)
                    setRatings(
                        Object.fromEntries(
                            result.ratings.map((r) => [
                                r.recordingId ?? r.recordingMbid,
                                r.rating,
                            ]),
                        ),
                    );
            })
            .catch(() => {
                if (!ctl.signal.aborted) setBroken(true);
            });
        return () => ctl.abort();
    }, [id, hasTracks, retry, version]);
    useEffect(() => {
        const saved = history.state?.trackReturn;
        if (
            !saved ||
            saved.album !== id ||
            saved.edition !== version ||
            !hasTracks
        )
            return;
        const row = document
            .getElementById("track-" + saved.track)
            ?.querySelector("a");
        if (!row) return;
        const frame = requestAnimationFrame(() => {
            const state = { ...history.state };
            delete state.trackReturn;
            history.replaceState(state, "");
            row.focus({ preventScroll: true });
            window.scrollBy(0, row.getBoundingClientRect().top - saved.top);
        });
        return () => cancelAnimationFrame(frame);
    }, [id, version, hasTracks]);

    return (
        <PreviewTracklist
            scope={id + ":" + (version ?? "")}
            id="tracklist"
            tabIndex={-1}
            className={css.tracklist}
        >
            <div className={css.sectionHead}>
                <div className={css.trackHeading}>
                    <h2>Tracklist</h2>
                    <MusicPreview
                        kind="album"
                        id={id}
                        title={data.releaseGroup.title}
                        artist={artist}
                    />
                </div>
                {editions.length > 1 && (
                    <button
                        type="button"
                        className={css.selector}
                        onClick={() => setChoosing(true)}
                    >
                        Change edition ({editions.length}){" "}
                        <Icon name="chev-down" size={15} />
                    </button>
                )}
            </div>
            {editions.length > 1 && (
                <p className={css.editionHint}>
                    Tracks vary by edition. Album ratings and reviews are
                    shared. Your collection stays the same.
                </p>
            )}
            {edition && (
                <div className={css.edition}>
                    {edition.musicbrainzId ? (
                        <a
                            href={`https://musicbrainz.org/release/${edition.musicbrainzId}`}
                            rel="noreferrer"
                            target="_blank"
                        >
                            {editionDetails(edition)}{" "}
                            <Icon name="external" size={12} />
                        </a>
                    ) : (
                        <span>{editionDetails(edition)}</span>
                    )}
                    {hasTracks && tracksStatus === "seeding" && !paused && (
                        <span>Checking other editions…</span>
                    )}
                </div>
            )}
            {broken && (
                <p role="alert" className={css.notice}>
                    Couldn’t load your track ratings.{" "}
                    <button onClick={() => setRetry((n) => n + 1)}>
                        Retry
                    </button>
                </p>
            )}
            {!hasTracks &&
                (waiting && !paused ? (
                    <div role="status" className={css.loading}>
                        Loading tracks…
                        {[1, 2, 3, 4].map((n) => (
                            <div key={n} />
                        ))}
                    </div>
                ) : (
                    <div className={css.empty} role="status">
                        {tracksStatus === "ready"
                            ? "No tracks are listed for this release."
                            : tracksStatus === "failed"
                              ? "We couldn’t fetch the tracks yet. Try again in a minute."
                              : "The tracklist is taking longer than usual."}{" "}
                        <button onClick={reload}>Check again</button>
                    </div>
                ))}
            {hasTracks && (
                <>
                    <div className={css.columnLabels}>
                        <span>
                            # <span className="sr-only">Preview</span>
                        </span>
                        <span>Title</span>
                        <span>Your rating</span>
                        <span>
                            <span className="sr-only">Duration</span>
                            <Glyph name="clock" size={15} />
                        </span>
                    </div>
                    {media
                        .filter((m) => m.tracks.length)
                        .map((m) => (
                            <div key={m.id}>
                                {media.length > 1 && (
                                    <h3 className={css.disc}>
                                        {m.format || "Disc"} {m.position}
                                        {m.title ? " · " + m.title : ""}
                                    </h3>
                                )}
                                {m.tracks.map((t) => {
                                    const recordingId =
                                        t.recordingId ?? t.recordingMbid;
                                    const rating = recordingId
                                        ? ratings?.[recordingId]
                                        : undefined;
                                    return (
                                        <div
                                            key={t.id}
                                            id={"track-" + t.id}
                                            className={css.track}
                                        >
                                            {recordingId ? (
                                                <MusicPreview
                                                    compact
                                                    number={
                                                        t.number || t.position
                                                    }
                                                    kind="track"
                                                    id={recordingId}
                                                    trackId={t.id}
                                                    title={t.title}
                                                    artist={artist}
                                                />
                                            ) : (
                                                <span className={css.number}>
                                                    {t.number || t.position}
                                                </span>
                                            )}
                                            {recordingId ? (
                                                <Link
                                                    prefetch={false}
                                                    href={
                                                        "/tracks/" +
                                                        recordingId +
                                                        (version
                                                            ? "?edition=" +
                                                              version +
                                                              "&track=" +
                                                              t.id
                                                            : "")
                                                    }
                                                    onClick={(event) => {
                                                        if (
                                                            event.button ||
                                                            event.ctrlKey ||
                                                            event.metaKey ||
                                                            event.altKey ||
                                                            event.shiftKey
                                                        )
                                                            return;
                                                        history.replaceState(
                                                            {
                                                                ...history.state,
                                                                trackReturn: {
                                                                    album: id,
                                                                    edition:
                                                                        version,
                                                                    track: t.id,
                                                                    top: event.currentTarget.getBoundingClientRect()
                                                                        .top,
                                                                },
                                                            },
                                                            "",
                                                        );
                                                    }}
                                                >
                                                    {t.title}
                                                </Link>
                                            ) : (
                                                <span>{t.title}</span>
                                            )}
                                            <button
                                                aria-label={`Rate track ${t.title}${rating != null ? ", rated " + rating : ""}`}
                                                className={css.trackRating}
                                                disabled={
                                                    !recordingId || !ratings
                                                }
                                                title={
                                                    !recordingId
                                                        ? "Recording unavailable"
                                                        : "Rate track"
                                                }
                                                data-rated={rating != null}
                                                onClick={() => setEditing(t)}
                                            >
                                                {recordingId ? (
                                                    <>
                                                        <Glyph
                                                            name="star"
                                                            size={15}
                                                            filled={
                                                                rating != null
                                                            }
                                                        />
                                                        {rating?.toFixed(1)}
                                                    </>
                                                ) : (
                                                    "—"
                                                )}
                                            </button>
                                            <span className={css.time}>
                                                {duration(t.lengthMs)}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        ))}
                </>
            )}
            {choosing && (
                <EditionPicker
                    editions={editions}
                    selected={version}
                    change={switchEdition}
                    close={() => setChoosing(false)}
                />
            )}
            {editing && (editing.recordingId ?? editing.recordingMbid) && (
                <RatingEditor
                    track
                    title={editing.title}
                    initial={
                        ratings?.[
                            editing.recordingId ?? editing.recordingMbid!
                        ] ?? null
                    }
                    close={() => setEditing(null)}
                    save={async (rating) => {
                        const key =
                            editing.recordingId ?? editing.recordingMbid!;
                        await updateTrack(key, rating);
                        setRatings((prev) => {
                            const next = { ...prev };
                            if (rating === null) delete next[key];
                            else next[key] = rating;
                            return next;
                        });
                    }}
                />
            )}
        </PreviewTracklist>
    );
}

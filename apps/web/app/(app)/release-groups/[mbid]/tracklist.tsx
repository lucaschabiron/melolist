"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "../../_components/primitives";
import {
    type AlbumData,
    type AlbumTrack,
    type Edition,
    duration,
    editionDetails,
} from "./album-data";
import { getRatings, updateTrack } from "./album-client";
import { Glyph, Modal, RatingEditor } from "./album-primitives";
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
        [editionDetails(e), e.country, e.title, e.musicbrainzId]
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
                        key={e.musicbrainzId}
                        disabled={busy || !e.trackCount}
                        aria-pressed={e.musicbrainzId === selected}
                        onClick={async () => {
                            if (selected === e.musicbrainzId) {
                                close();
                                return;
                            }
                            setBusy(true);
                            try {
                                await change(e.musicbrainzId);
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
                                    " · " + e.musicbrainzId.slice(0, 8)}
                            </small>
                        </span>
                        {e.musicbrainzId === selected ? (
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
    const id = data.releaseGroup.musicbrainzId;
    const hasTracks = media.some((m) => m.tracks.length > 0);
    const waiting = tracksStatus === "pending" || tracksStatus === "seeding";
    const version = edition?.musicbrainzId;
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
                                r.recordingMbid,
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
    return (
        <section className={css.tracklist}>
            <div className={css.sectionHead}>
                <h2>Tracklist</h2>
                {editions.length > 1 && (
                    <button
                        type="button"
                        className={css.selector}
                        onClick={() => setChoosing(true)}
                    >
                        {editions.length} editions{" "}
                        <Icon name="chev-down" size={15} />
                    </button>
                )}
            </div>
            {edition && (
                <div className={css.edition}>
                    <a
                        href={`https://musicbrainz.org/release/${edition.musicbrainzId}`}
                        rel="noreferrer"
                        target="_blank"
                    >
                        {editionDetails(edition)}{" "}
                        <Icon name="external" size={12} />
                    </a>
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
                        Loading tracks from MusicBrainz…
                        {[1, 2, 3, 4].map((n) => (
                            <div key={n} />
                        ))}
                    </div>
                ) : (
                    <div className={css.empty} role="status">
                        {tracksStatus === "ready"
                            ? "No tracks are listed for this release."
                            : "The tracklist is taking longer than usual."}{" "}
                        <button onClick={reload}>Check again</button>
                    </div>
                ))}
            {hasTracks && (
                <>
                    <div className={css.columnLabels}>
                        <span>#</span>
                        <span>Title</span>
                        <span>Your rating</span>
                        <span aria-label="Duration">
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
                                    const rating = t.recordingMbid
                                        ? ratings?.[t.recordingMbid]
                                        : undefined;
                                    return (
                                        <div key={t.id} className={css.track}>
                                            <span className={css.number}>
                                                {t.number ?? t.position}
                                            </span>
                                            {t.recordingMbid ? (
                                                <Link
                                                    prefetch={false}
                                                    href={`/tracks/${t.recordingMbid}`}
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
                                                    !t.recordingMbid || !ratings
                                                }
                                                title={
                                                    !t.recordingMbid
                                                        ? "Recording unavailable"
                                                        : "Rate track"
                                                }
                                                data-rated={rating != null}
                                                onClick={() => setEditing(t)}
                                            >
                                                {t.recordingMbid ? (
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
            {editing?.recordingMbid && (
                <RatingEditor
                    title={editing.title}
                    initial={ratings?.[editing.recordingMbid] ?? null}
                    close={() => setEditing(null)}
                    save={async (rating) => {
                        const key = editing.recordingMbid!;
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
        </section>
    );
}

import Link from "next/link";
import type { SequenceTrack } from "../../lib/public-music";
import { url } from "../../lib/public-music";
import { duration } from "../lib/duration";
import { Icon } from "./icons";
import css from "./album-sequence.module.css";

export function AlbumSequence({
    tracks,
    album,
    member = false,
}: {
    tracks?: SequenceTrack[];
    album: string;
    member?: boolean;
}) {
    const current = tracks?.find((t) => t.current);
    if (!current || !tracks || current.total < 2) return null;
    return (
        <section className={css.sequence} aria-labelledby="sequence-heading">
            <div className={css.heading}>
                <h2 id="sequence-heading">{album}</h2>
                <span>
                    Track {current.position} of {current.total}
                </span>
            </div>
            <ol start={tracks[0]!.position}>
                {tracks.map((t) => {
                    const row = (
                        <>
                            <span className={css.position} aria-hidden="true">
                                {String(t.position).padStart(2, "0")}
                            </span>
                            <span>{t.title}</span>
                            <span className={css.duration}>
                                {duration(t.ms)}
                            </span>
                            {t.current ? (
                                <Icon name="disc" />
                            ) : t.id ? (
                                <Icon name="chev-right" size={16} />
                            ) : null}
                        </>
                    );
                    return (
                        <li
                            key={t.trackId}
                            aria-current={t.current ? "page" : undefined}
                        >
                            {t.id && !t.current ? (
                                <Link
                                    prefetch={false}
                                    href={
                                        member
                                            ? "/tracks/" +
                                              t.id +
                                              "?edition=" +
                                              t.edition +
                                              "&track=" +
                                              t.trackId
                                            : url("track", t.id, t.title) +
                                              "?track=" +
                                              t.trackId
                                    }
                                >
                                    {row}
                                </Link>
                            ) : (
                                <div>{row}</div>
                            )}
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}

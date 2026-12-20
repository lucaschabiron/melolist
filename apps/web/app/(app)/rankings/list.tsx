"use client";
import { SectionLink } from "../../_ui/section-link";
import { CoverArt } from "../../_ui/artwork";
import { Icon } from "../../_ui/icons";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { Kind, SharedEntry, Row } from "@melolist/api/rankings";

import { request } from "../albums/[mbid]/album-client";
import css from "./rankings.module.css";

export const label = (kind: Kind) => (kind === "albums" ? "Albums" : "Tracks");
export function art(src: string | null) {
    return (
        src?.replace(
            /^(https:\/\/coverartarchive\.org\/release-group\/[a-f0-9-]+\/front)$/i,
            "$1-500",
        ) ?? null
    );
}
export function byline(item: SharedEntry, kind: Kind) {
    return [item.artist, kind === "albums" ? item.year : item.album]
        .filter(Boolean)
        .join(" · ");
}
export function RowLink({
    item,
    kind,
    position,
    fixed,
}: {
    fixed?: boolean;
    item: SharedEntry;
    kind: Kind;
    position: number;
}) {
    return (
        <Link
            prefetch={false}
            href={(kind === "albums" ? "/albums/" : "/tracks/") + item.id}
            className={css.link}
        >
            <b>{position}</b>
            <CoverArt
                alt=""
                src={art(item.cover)}
                title={item.title}
                seed={item.id}
                size={43}
            />
            <div>
                <strong title={item.title}>{item.title}</strong>
                <small>
                    {fixed && <span className={css.fixed}>Fixed · </span>}
                    {byline(item, kind)}
                </small>
            </div>
        </Link>
    );
}
export function Standing({
    row,
    kind,
    move,
    delta,
    disabled,
}: {
    row: Row;
    kind: Kind;
    move: () => void;
    delta: number;
    disabled: boolean;
}) {
    return (
        <li className={css.row} data-up={delta > 0}>
            <RowLink
                item={row}
                kind={kind}
                position={row.rank}
                fixed={row.manual}
            />
            {delta !== 0 && (
                <span
                    className={css.delta}
                    role="img"
                    aria-label={(delta > 0 ? "Up " : "Down ") + Math.abs(delta)}
                >
                    {delta > 0 ? "↑" : "↓"}
                    {Math.abs(delta)}
                </span>
            )}
            <button
                type="button"
                className={css.move}
                data-fixed={row.manual}
                title={row.manual ? "Fixed position" : "Move to position"}
                aria-label={
                    "Move " +
                    row.title +
                    (row.manual ? " from fixed position " : " from position ") +
                    row.rank
                }
                onClick={move}
                disabled={disabled}
            >
                {row.manual ? (
                    <Icon name="pin" size={16} />
                ) : (
                    <svg
                        width="16"
                        height="18"
                        viewBox="0 0 16 18"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                    >
                        <path d="M5 15V3m-3 3 3-3 3 3M11 3v12m-3-3 3 3 3-3" />
                    </svg>
                )}
            </button>
        </li>
    );
}

type Publication = Partial<Record<Kind, SharedEntry[]>>;
export function ProfileRankings({
    handle,
    own,
    selectedKind,
}: {
    handle: string;
    own: boolean;
    selectedKind?: Kind;
}) {
    const [lists, setLists] = useState<Publication | null>(null);
    const [error, setError] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let controller: AbortController | undefined;
        function refresh() {
            controller?.abort();
            controller = new AbortController();
            const { signal } = controller;
            void request<Publication>(
                "users/" + encodeURIComponent(handle) + "/rankings",
                "GET",
                undefined,
                signal,
            )
                .then((result) => {
                    if (signal.aborted) return;
                    setError(false);
                    setLists(result);
                })
                .catch(() => {
                    if (signal.aborted) return;
                    setLists(null);
                    setError(true);
                });
        }
        // A shared board or profile can become private while the tab is away.
        const restore = (e: PageTransitionEvent) => {
            if (e.persisted) refresh();
        };
        refresh();
        window.addEventListener("focus", refresh);
        window.addEventListener("pageshow", restore);
        return () => {
            controller?.abort();
            window.removeEventListener("focus", refresh);
            window.removeEventListener("pageshow", restore);
        };
    }, [handle, attempt]);
    const kind = selectedKind ?? (lists?.albums ? "albums" : "tracks");
    const items = lists?.[kind];
    return (
        <section className={css.profile}>
            <div className={css.line}>
                <h2 className="ui-panel-title">Rankings</h2>
                {own && (
                    <Link className={css.text} href="/rankings">
                        Manage rankings →
                    </Link>
                )}
            </div>
            {error ? (
                <p role="alert">
                    Couldn’t load rankings.{" "}
                    <button
                        className={css.text}
                        onClick={() => {
                            setError(false);
                            setAttempt((n) => n + 1);
                        }}
                    >
                        Retry
                    </button>
                </p>
            ) : !lists ? (
                <p role="status">Loading rankings…</p>
            ) : !lists.albums && !lists.tracks ? (
                <p>
                    {own
                        ? "Your rankings are private. Choose a top list to share from Rankings."
                        : "No rankings shared yet."}
                </p>
            ) : (
                <>
                    <nav
                        className={"ui-tabs " + css.tabs}
                        aria-label="Published rankings"
                    >
                        {(["albums", "tracks"] as const).map(
                            (k) =>
                                (lists[k] || k === kind) && (
                                    <SectionLink
                                        key={k}
                                        current={kind === k}
                                        href={
                                            "/profile/" +
                                            encodeURIComponent(handle) +
                                            "?tab=rankings&kind=" +
                                            k
                                        }
                                    >
                                        {label(k)}
                                    </SectionLink>
                                ),
                        )}
                    </nav>
                    {!items ? (
                        <p>
                            This {kind === "tracks" ? "track" : "album"} ranking
                            isn’t shared.
                        </p>
                    ) : items.length ? (
                        <ol>
                            {items.map((item, i) => (
                                <li className={css.row} key={item.id}>
                                    <RowLink
                                        item={item}
                                        kind={kind}
                                        position={i + 1}
                                    />
                                </li>
                            ))}
                        </ol>
                    ) : (
                        <p>No ranked {kind} yet.</p>
                    )}
                </>
            )}
        </section>
    );
}

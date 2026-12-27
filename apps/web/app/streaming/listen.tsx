"use client";
import { trackAction } from "../lib/analytics";
import { useRef, useState } from "react";
import { Modal } from "../_ui/dialog";
import { createPortal } from "react-dom";
import { useStreamingService } from "./use-service";
import { apiBaseUrl } from "../../lib/config";
import {
    destination,
    listenPath,
    names,
    type Kind,
    type Matches,
    type Provider,
} from "./links";
import { marks } from "./marks";
import css from "./listen.module.css";

type Props = { kind: Kind; id: string; title: string; artist?: string };
export function Listen({ kind, id, title, artist }: Props) {
    const service = useStreamingService();
    const preferred = service === "ask" ? null : service;
    const [open, setOpen] = useState(false);
    const latestOpen = useRef(0);
    const [result, setResult] = useState<{
        key: string;
        links: Matches;
        failed?: boolean;
    } | null>(null);
    const key = kind + "/" + id;
    const links = result?.key === key ? result.links : null;
    const query = [artist, title].filter(Boolean).join(" ");
    async function show() {
        trackAction("streaming-opened", { kind });
        setOpen(true);
        // Even reopening cached links supersedes a pending lookup for another pick.
        const opening = ++latestOpen.current;
        if (links && !result?.failed) return;
        try {
            const r = await fetch(
                new URL("catalog/public/listen/" + key, apiBaseUrl),
                {
                    credentials: "omit",
                    signal: AbortSignal.timeout(5500),
                },
            );
            if (!r.ok) throw Error();
            const matches: Matches = await r.json();
            if (opening === latestOpen.current)
                setResult({ key, links: matches });
        } catch {
            if (opening === latestOpen.current)
                setResult({ key, links: {}, failed: true });
        }
    }
    return (
        <>
            {preferred ? (
                <span className={css.split}>
                    <a
                        className={css.trigger}
                        data-listen=""
                        href={
                            links
                                ? destination(
                                      preferred,
                                      kind,
                                      query,
                                      links[preferred],
                                  ).href
                                : listenPath(preferred, kind, id, query)
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() =>
                            trackAction("streaming-clicked", {
                                kind,
                                provider: preferred,
                            })
                        }
                        aria-label={"Listen on " + names[preferred]}
                    >
                        <svg
                            viewBox="0 0 24 24"
                            width="17"
                            height="17"
                            fill="currentColor"
                            aria-hidden="true"
                        >
                            <path d={marks[preferred]} />
                        </svg>
                        {names[preferred]}
                    </a>
                    <button
                        className={css.more}
                        data-listen=""
                        type="button"
                        aria-label="Other streaming services"
                        aria-haspopup="dialog"
                        onClick={show}
                    >
                        <svg
                            viewBox="0 0 20 20"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.7"
                            width="16"
                            height="16"
                            aria-hidden="true"
                        >
                            <path d="m5 8 5 5 5-5" />
                        </svg>
                    </button>
                </span>
            ) : (
                <button
                    type="button"
                    className={css.trigger}
                    data-listen=""
                    aria-haspopup="dialog"
                    onClick={show}
                >
                    <svg
                        viewBox="0 0 20 20"
                        width="16"
                        height="16"
                        fill="currentColor"
                        aria-hidden="true"
                    >
                        <path d="M5 3.8a1 1 0 0 1 1.53-.85l10 6.2a1 1 0 0 1 0 1.7l-10 6.2A1 1 0 0 1 5 16.2Z" />
                    </svg>
                    Listen on
                </button>
            )}
            {open &&
                createPortal(
                    <Modal label="Listen on" close={() => setOpen(false)}>
                        <div className={css.inner}>
                            <h2>
                                Listen <em>on</em>
                            </h2>
                            <p className={css.credit}>
                                {title}
                                {artist && <> · {artist}</>}
                            </p>
                            <div className={css.list} aria-busy={!links}>
                                {(Object.keys(names) as Provider[]).map(
                                    (service) => {
                                        const { href, direct } = destination(
                                            service,
                                            kind,
                                            query,
                                            links?.[service],
                                        );
                                        const label = direct
                                            ? "Open"
                                            : "Search";
                                        const content = (
                                            <>
                                                <svg
                                                    viewBox="0 0 24 24"
                                                    width="23"
                                                    height="23"
                                                    fill="currentColor"
                                                    aria-hidden="true"
                                                >
                                                    <path d={marks[service]} />
                                                </svg>
                                                {names[service]}
                                                {links && (
                                                    <span>
                                                        {label}
                                                        <svg
                                                            viewBox="0 0 20 20"
                                                            width="16"
                                                            height="16"
                                                            fill="none"
                                                            stroke="currentColor"
                                                            strokeWidth="1.6"
                                                            aria-hidden="true"
                                                        >
                                                            {direct ? (
                                                                <path d="M4 16 16 4M5 4h11v11" />
                                                            ) : (
                                                                <>
                                                                    <circle
                                                                        cx="8"
                                                                        cy="8"
                                                                        r="5.5"
                                                                    />
                                                                    <path d="m12 12 5 5" />
                                                                </>
                                                            )}
                                                        </svg>
                                                    </span>
                                                )}
                                            </>
                                        );
                                        return links ? (
                                            <a
                                                key={service}
                                                data-direct={direct}
                                                href={href}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                aria-label={
                                                    direct
                                                        ? "Open in " +
                                                          names[service]
                                                        : "Search on " +
                                                          names[service]
                                                }
                                                onClick={() => {
                                                    trackAction(
                                                        "streaming-clicked",
                                                        {
                                                            kind,
                                                            provider: service,
                                                        },
                                                    );
                                                    setOpen(false);
                                                }}
                                            >
                                                {content}
                                            </a>
                                        ) : (
                                            <div key={service}>{content}</div>
                                        );
                                    },
                                )}
                            </div>
                            <p className={css.note} role="status">
                                {!links
                                    ? "Finding direct links…"
                                    : kind === "album"
                                      ? "Editions may vary by service."
                                      : "Links open in a new tab or app."}
                            </p>
                        </div>
                    </Modal>,
                    document.body,
                )}
        </>
    );
}

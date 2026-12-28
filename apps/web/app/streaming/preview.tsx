"use client";

import {
    createContext,
    useContext,
    useEffect,
    useId,
    useLayoutEffect,
    useRef,
    useState,
    type ComponentProps,
    type KeyboardEvent,
    type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Button } from "../_ui/controls";
import { Icon } from "../_ui/icons";
import { applePlayer, destination } from "./links";
import { lookupLinks } from "./lookup";
import { setPreviewChoice, usePreviewChoice } from "./preview-consent";
import { PreviewNotice, StorageWarning } from "./preview-preference";
import css from "./preview.module.css";

type Item = {
    kind: "album" | "track";
    id: string;
    trackId?: string;
    title: string;
    artist: string;
};

type Selection = {
    item: Item;
    matches: Map<string, string>;
    button: HTMLButtonElement;
    keyboard: boolean;
    previous?: HTMLButtonElement;
    next?: HTMLButtonElement;
    focusStep?: string;
    triggerId: string;
    scope: string;
};

const PreviewContext = createContext<{
    panelId: string;
    scope: string;
    active?: string;
    matches?: Map<string, string>;
    select: (next: Selection | null) => void;
} | null>(null);

// The controls keep their DOM identity between votes. Only the player and
// its pending lookup belong to the current pair or release.
export function PreviewGroup({
    children,
    scope,
    docked = false,
}: {
    children: ReactNode;
    scope: string;
    docked?: boolean;
}) {
    const panelId = useId();
    const [selected, select] = useState<Selection | null>(null);
    if (selected && selected.scope !== scope) select(null);
    const panel = selected && selected.scope === scope && (
        <PreviewPanel
            key={selected.triggerId}
            selected={selected}
            docked={docked}
            panelId={panelId}
            close={() => {
                select(null);
                selected.button.focus({ preventScroll: true });
            }}
        />
    );
    return (
        <PreviewContext.Provider
            value={{
                panelId,
                scope,
                active: selected?.triggerId,
                matches: selected?.matches,
                select,
            }}
        >
            {children}
            {panel && docked ? createPortal(panel, document.body) : panel}
        </PreviewContext.Provider>
    );
}

export function PreviewTracklist({
    scope,
    ...section
}: ComponentProps<"section"> & { scope: string }) {
    return (
        <PreviewGroup scope={scope} docked>
            <section data-preview-sources="" {...section} />
        </PreviewGroup>
    );
}

function escape(event: KeyboardEvent, close: () => void) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close();
}

// Use the rendered track order, including multi-disc editions. Missing
// recordings have no control and are skipped. The album is a separate choice.
function neighbours(button: HTMLButtonElement) {
    const source = button.closest("[data-preview-sources]");
    const buttons = Array.from(
        source?.querySelectorAll<HTMLButtonElement>(
            'button[data-preview]:not([data-preview="album"]):enabled',
        ) ?? [],
    );
    const index = buttons.indexOf(button);
    if (index < 0) return {};
    return { previous: buttons[index - 1], next: buttons[index + 1] };
}

export function MusicPreview({
    compact,
    number,
    disabled,
    ...item
}: Item & { compact?: boolean; number?: string | number; disabled?: boolean }) {
    const group = useContext(PreviewContext);
    const triggerId = useId();
    if (!group) throw new Error("Missing preview group");
    const { active, select, scope, panelId } = group;
    const expanded = active === triggerId;
    const label =
        "Preview " + item.title + " by " + item.artist + " on Apple Music";
    return (
        <button
            type="button"
            className={css.trigger}
            data-preview={
                number != null ? "index" : compact ? "sleeve" : "album"
            }
            aria-expanded={expanded}
            aria-controls={expanded ? panelId : undefined}
            aria-label={label}
            title={label}
            disabled={disabled}
            onKeyDown={(e) => {
                if (expanded) escape(e, () => select(null));
            }}
            onClick={(e) =>
                select(
                    expanded
                        ? null
                        : {
                              triggerId,
                              scope,
                              item,
                              matches: group.matches ?? new Map(),
                              button: e.currentTarget,
                              ...neighbours(e.currentTarget),
                              focusStep:
                                  document.activeElement?.getAttribute(
                                      "data-step",
                                  ) ?? undefined,
                              keyboard: e.detail === 0,
                          },
                )
            }
        >
            {number != null && (
                <span className={css.number} data-track-number="">
                    {number}
                </span>
            )}
            <span className={css.symbol} aria-hidden="true" />
            {!compact && (
                <span>{expanded ? "Close preview" : "Preview album"}</span>
            )}
        </button>
    );
}

function PreviewPanel({
    selected,
    docked,
    panelId,
    close,
}: {
    selected: Selection;
    docked: boolean;
    panelId: string;
    close: () => void;
}) {
    const { kind, id, trackId, title, artist } = selected.item;
    const panel = useRef<HTMLElement>(null);
    const dismiss = useRef<HTMLButtonElement>(null);

    useLayoutEffect(() => {
        const node = panel.current!;
        const { button, keyboard } = selected;
        const root = document.documentElement;
        if (keyboard) {
            const step =
                selected.focusStep &&
                Array.from(
                    node.querySelectorAll<HTMLButtonElement>(
                        "button[data-step]:enabled",
                    ),
                ).find((el) => el.dataset.step === selected.focusStep);
            (step || dismiss.current)?.focus({ preventScroll: true });
        }

        // Reveal the controls as the lookup completes without scrolling the
        // covers out of reach. In a short dialog the player scrolls inside it.
        function measure() {
            if (!docked) {
                if (
                    node.offsetHeight > 0 &&
                    node.getBoundingClientRect().top >= 0
                ) {
                    node.scrollIntoView({
                        block: "nearest",
                        inline: "nearest",
                    });
                }
                return;
            }
            const height = node.offsetHeight;
            const rect = button.getBoundingClientRect();
            root.style.setProperty("--preview-height", height + "px");
            if (
                rect.top < window.innerHeight &&
                rect.bottom > window.innerHeight - height
            ) {
                button.scrollIntoView({ block: "nearest" });
            }
        }
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => {
            observer.disconnect();
            if (docked) root.style.removeProperty("--preview-height");
        };
    }, [docked, selected]);

    // Only keep successful identifiers while this panel is open. Revisiting
    // either side is immediate and a failed lookup remains retryable.
    const { matches } = selected;
    const matchKey = [kind, id, trackId].join(":");
    const [match, setMatch] = useState<
        { apple?: string; failed?: boolean } | undefined
    >(() =>
        matches.has(matchKey) ? { apple: matches.get(matchKey) } : undefined,
    );
    const { choice, temporary } = usePreviewChoice();
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (matches.has(matchKey)) return;
        const controller = new AbortController();
        const { signal } = controller;
        void lookupLinks(kind, id, signal, trackId)
            .then(({ apple }) => {
                if (signal.aborted) return;
                if (apple && destination("apple", kind, "", apple).direct) {
                    matches.set(matchKey, apple);
                }
                setMatch({ apple });
            })
            .catch(() => {
                if (!signal.aborted) setMatch({ failed: true });
            });
        return () => controller.abort();
    }, [kind, id, trackId, attempt, matchKey, matches]);

    // The consent action disappears when the choice changes. Keep focus
    // inside the panel so Escape still closes it (including in Quick Duel).
    function changeChoice(next: Parameters<typeof setPreviewChoice>[0]) {
        dismiss.current?.focus({ preventScroll: true });
        setSettings(false);
        setPreviewChoice(next);
    }

    const player = applePlayer(kind, match?.apple, navigator.language);
    const link = destination("apple", kind, artist + " " + title, match?.apple);
    const [folded, setFolded] = useState(false);
    const [settings, setSettings] = useState(false);
    const { previous, next } = selected;
    const opposite = previous ?? next;
    const enabled = !!player && choice === "allow";
    const source = link.direct
        ? "Open in Apple Music"
        : "Search on Apple Music";
    const contentId = panelId + "-content";

    return (
        <section
            ref={panel}
            id={panelId}
            data-preview-panel={docked ? "bottom" : "duel"}
            data-folded={folded}
            data-player={
                enabled || (!match && choice === "allow") ? kind : undefined
            }
            aria-label="Apple Music preview"
            className={docked ? css.dock : css.inline}
            onKeyDown={(e) => escape(e, close)}
        >
            <div className={css.inner}>
                <div className={css.bar}>
                    <div className={css.heading} aria-live="polite">
                        <strong title={title} translate="no">
                            {title}
                        </strong>
                        {match ? (
                            <a
                                href={link.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={source}
                                title={source}
                            >
                                <span translate="no">
                                    {link.direct ? "Apple Music" : source}
                                </span>
                                <Icon name="external" size={13} />
                            </a>
                        ) : (
                            <span role="status">Finding {kind}…</span>
                        )}
                    </div>
                    <div className={css.tools}>
                        {docked && opposite && (
                            <>
                                <button
                                    type="button"
                                    data-step="previous"
                                    disabled={!previous}
                                    title="Previous track"
                                    aria-label="Previous track"
                                    onClick={() => previous?.click()}
                                >
                                    <Icon name="chev-left" size={20} />
                                </button>
                                <button
                                    type="button"
                                    data-step="next"
                                    disabled={!next}
                                    title="Next track"
                                    aria-label="Next track"
                                    onClick={() => next?.click()}
                                >
                                    <Icon name="chev-right" size={20} />
                                </button>
                            </>
                        )}
                        {!docked && opposite && (
                            <button
                                type="button"
                                data-step="switch"
                                className={css.swap}
                                aria-label="Switch preview"
                                title={opposite.title}
                                onClick={() => opposite.click()}
                            >
                                {previous && (
                                    <Icon name="chev-left" size={16} />
                                )}
                                Switch
                                {next && <Icon name="chev-right" size={16} />}
                            </button>
                        )}
                        {choice === "allow" &&
                            !folded &&
                            (enabled || !match) && (
                                <button
                                    type="button"
                                    disabled={!match}
                                    data-settings=""
                                    aria-label="Preview settings"
                                    title="Preview settings"
                                    aria-expanded={settings}
                                    aria-controls={panelId + "-settings"}
                                    onClick={() => setSettings(!settings)}
                                >
                                    <Icon name="settings" size={18} />
                                </button>
                            )}
                        <button
                            type="button"
                            aria-label={
                                folded ? "Expand preview" : "Minimize preview"
                            }
                            title={
                                folded ? "Expand preview" : "Minimize preview"
                            }
                            aria-controls={contentId}
                            aria-expanded={!folded}
                            onClick={() => {
                                setSettings(false);
                                setFolded(!folded);
                            }}
                        >
                            <span className={folded ? css.up : undefined}>
                                <Icon name="chev-down" size={19} />
                            </span>
                        </button>
                        <button
                            type="button"
                            ref={dismiss}
                            aria-label="Close preview"
                            title="Close preview"
                            onClick={close}
                        >
                            <Icon name="x" size={20} />
                        </button>
                    </div>
                </div>
                <div className={css.content} id={contentId} hidden={folded}>
                    {!match && choice === "allow" && (
                        <div className={css.placeholder} aria-hidden="true" />
                    )}
                    {match &&
                        (!player ? (
                            <div className={css.message}>
                                <p role="status">
                                    {match.failed
                                        ? "Couldn’t reach Apple Music."
                                        : "No matching " +
                                          kind +
                                          " on Apple Music."}
                                </p>
                                <Button
                                    tone="quiet"
                                    onClick={() => {
                                        dismiss.current?.focus({
                                            preventScroll: true,
                                        });
                                        setMatch(undefined);
                                        setAttempt((n) => n + 1);
                                    }}
                                >
                                    Try again
                                </Button>
                            </div>
                        ) : enabled ? (
                            <>
                                <div
                                    id={panelId + "-settings"}
                                    hidden={!settings}
                                >
                                    <div className={css.message}>
                                        <p>
                                            Apple Music previews are on in this
                                            browser.
                                        </p>
                                        <Button
                                            tone="quiet"
                                            onClick={() =>
                                                changeChoice("block")
                                            }
                                        >
                                            Turn off previews
                                        </Button>
                                    </div>
                                </div>
                                <iframe
                                    className={css.player}
                                    title={
                                        "Apple Music preview of " +
                                        title +
                                        " by " +
                                        artist
                                    }
                                    src={player}
                                    height={kind === "album" ? 350 : 175}
                                    referrerPolicy="no-referrer"
                                    allow="encrypted-media"
                                />
                            </>
                        ) : choice === "block" ? (
                            <div className={css.message}>
                                <p role="status">
                                    Previews are off in this browser.
                                </p>
                                <Button
                                    tone="quiet"
                                    onClick={() => changeChoice("ask")}
                                >
                                    Change choice
                                </Button>
                            </div>
                        ) : (
                            <div className={css.consent}>
                                <PreviewNotice compact />
                                <div className={css.actions}>
                                    <Button
                                        tone="secondary"
                                        onClick={() => changeChoice("block")}
                                    >
                                        Block
                                    </Button>
                                    <Button
                                        tone="secondary"
                                        onClick={() => changeChoice("allow")}
                                    >
                                        Allow and load
                                    </Button>
                                </div>
                            </div>
                        ))}
                    {player && temporary && <StorageWarning />}
                </div>
            </div>
        </section>
    );
}

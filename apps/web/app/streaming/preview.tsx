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
import { Glyph, Icon } from "../_ui/icons";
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
    button: HTMLButtonElement;
    keyboard: boolean;
    triggerId: string;
    scope: string;
};

const PreviewContext = createContext<{
    panelId: string;
    scope: string;
    active?: string;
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
            value={{ panelId, scope, active: selected?.triggerId, select }}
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
            <section {...section} />
        </PreviewGroup>
    );
}

function escape(event: KeyboardEvent, close: () => void) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close();
}

export function MusicPreview({
    compact,
    disabled,
    ...item
}: Item & { compact?: boolean; disabled?: boolean }) {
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
            data-preview=""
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
                              button: e.currentTarget,
                              keyboard: e.detail === 0,
                          },
                )
            }
        >
            <Glyph name="headphones" size={18} />
            {!compact && "Preview"}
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
        if (keyboard) dismiss.current?.focus({ preventScroll: true });
        if (!docked) {
            // Reveal the controls without scrolling past the two choices.
            dismiss.current?.scrollIntoView({ block: "nearest" });
            return;
        }

        // Reserve the actual dock height, including wrapped notices and the
        // safe area. Last tracks and footer links must stay reachable.
        const root = document.documentElement;
        function measure() {
            const height = node.offsetHeight;
            root.style.setProperty("--preview-height", height + "px");
            const rect = button.getBoundingClientRect();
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
            root.style.removeProperty("--preview-height");
        };
    }, [docked, selected]);

    const [match, setMatch] = useState<{ apple?: string; failed?: boolean }>();
    const { choice, temporary } = usePreviewChoice();
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        void lookupLinks(kind, id, signal, trackId)
            .then(({ apple }) => {
                if (!signal.aborted) setMatch({ apple });
            })
            .catch(() => {
                if (!signal.aborted) setMatch({ failed: true });
            });
        return () => controller.abort();
    }, [kind, id, trackId, attempt]);

    // The consent action disappears when the choice changes. Keep focus
    // inside the panel so Escape still closes it (including in Quick Duel).
    function changeChoice(next: Parameters<typeof setPreviewChoice>[0]) {
        dismiss.current?.focus({ preventScroll: true });
        setPreviewChoice(next);
    }

    const player = applePlayer(kind, match?.apple, navigator.language);
    const link = destination("apple", kind, artist + " " + title, match?.apple);
    return (
        <section
            ref={panel}
            id={panelId}
            data-preview-panel={docked ? "bottom" : "duel"}
            aria-label="Apple Music preview"
            className={docked ? css.dock : css.inline}
            onKeyDown={(e) => escape(e, close)}
        >
            <div className={css.inner}>
                <div className={css.heading} aria-live="polite">
                    <strong title={title}>{title}</strong>
                    <span title={artist}>{artist}</span>
                </div>
                <button
                    type="button"
                    ref={dismiss}
                    aria-label="Close preview"
                    className={css.close}
                    onClick={close}
                >
                    <Icon name="x" size={19} />
                </button>
                <div className={css.content}>
                    {!match ? (
                        <p role="status">Finding this {kind} on Apple Music…</p>
                    ) : !player ? (
                        <>
                            <p role="status">
                                {match.failed
                                    ? "Couldn’t reach the catalogue."
                                    : "No exact Apple Music match is available for this " +
                                      kind +
                                      "."}
                            </p>
                            <Button
                                tone="secondary"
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
                        </>
                    ) : choice === "allow" ? (
                        <iframe
                            className={css.player}
                            title={"Apple Music preview of " + title}
                            src={player}
                            height={kind === "album" ? 450 : 175}
                            referrerPolicy="no-referrer"
                            allow="encrypted-media"
                        />
                    ) : choice === "block" ? (
                        <>
                            <p role="status">
                                Apple Music previews are off in this browser.
                            </p>
                            <Button
                                tone="quiet"
                                onClick={() => changeChoice("ask")}
                            >
                                Change choice
                            </Button>
                        </>
                    ) : (
                        <>
                            <PreviewNotice />
                            <p>
                                Allow the player for all previews? This browser
                                remembers your choice for six months. You can
                                change it at any time.
                            </p>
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
                        </>
                    )}
                    {player && temporary && <StorageWarning />}
                </div>
                {match && (
                    <div className={css.footer}>
                        <a
                            href={link.href}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {link.direct
                                ? "Open in Apple Music"
                                : "Search on Apple Music"}
                            <Icon name="external" size={15} />
                        </a>
                        {player && choice === "allow" && (
                            <Button
                                tone="quiet"
                                onClick={() => changeChoice("block")}
                            >
                                Turn off previews
                            </Button>
                        )}
                        {kind === "album" && player && (
                            <span>Editions may vary.</span>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
}

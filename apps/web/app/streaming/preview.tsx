"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "../_ui/controls";
import { Modal } from "../_ui/dialog";
import { Glyph, Icon } from "../_ui/icons";
import { applePlayer, destination } from "./links";
import { lookupLinks } from "./lookup";
import { setPreviewChoice, usePreviewChoice } from "./preview-consent";
import { PreviewNotice, StorageWarning } from "./preview-preference";
import css from "./preview.module.css";

type Item = {
    kind: "album" | "track";
    id: string;
    title: string;
    artist: string;
};

export function MusicPreview({
    compact,
    disabled,
    ...item
}: Item & { compact?: boolean; disabled?: boolean }) {
    const [open, setOpen] = useState(false);
    const label =
        "Preview " + item.title + " by " + item.artist + " on Apple Music";
    return (
        <>
            <button
                type="button"
                className={css.trigger}
                data-preview=""
                aria-haspopup="dialog"
                aria-label={label}
                title={label}
                disabled={disabled}
                onClick={() => setOpen(true)}
            >
                <Glyph name="headphones" size={18} />
                {!compact && "Preview"}
            </button>
            {open &&
                createPortal(
                    <PreviewDialog
                        key={item.kind + item.id}
                        {...item}
                        close={() => setOpen(false)}
                    />,
                    document.body,
                )}
        </>
    );
}

// Closing the dialog cancels its lookup and unmounts the player.
function PreviewDialog({
    kind,
    id,
    title,
    artist,
    close,
}: Item & { close: () => void }) {
    const [match, setMatch] = useState<{ apple?: string; failed?: boolean }>();
    const { choice, temporary } = usePreviewChoice();
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        void lookupLinks(kind, id, signal)
            .then(({ apple }) => {
                if (!signal.aborted) setMatch({ apple });
            })
            .catch(() => {
                if (!signal.aborted) setMatch({ failed: true });
            });
        return () => controller.abort();
    }, [kind, id, attempt]);

    const player = applePlayer(kind, match?.apple, navigator.language);
    const link = destination("apple", kind, artist + " " + title, match?.apple);
    return (
        <Modal label="Apple Music preview" close={close}>
            <h2 className={css.title}>{title}</h2>
            <p className={css.artist}>{artist}</p>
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
                        onClick={() => setPreviewChoice("ask")}
                    >
                        Change choice
                    </Button>
                </>
            ) : (
                <>
                    <PreviewNotice />
                    <p>
                        Allow the player for all previews? This browser
                        remembers your choice for six months. You can change it
                        at any time.
                    </p>
                    <div className={css.actions}>
                        <Button
                            tone="secondary"
                            onClick={() => setPreviewChoice("block")}
                        >
                            Block
                        </Button>
                        <Button
                            tone="secondary"
                            onClick={() => setPreviewChoice("allow")}
                        >
                            Allow and load
                        </Button>
                    </div>
                </>
            )}
            {player && temporary && <StorageWarning />}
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
                            onClick={() => setPreviewChoice("block")}
                        >
                            Turn off previews
                        </Button>
                    )}
                    {kind === "album" && player && (
                        <span>Editions may vary.</span>
                    )}
                </div>
            )}
        </Modal>
    );
}

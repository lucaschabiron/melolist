"use client";

import { useId } from "react";
import { setPreviewChoice, usePreviewChoice } from "./preview-consent";
import css from "./preview.module.css";

export function PreviewNotice({ compact = false }: { compact?: boolean }) {
    return (
        <p>
            {compact
                ? "Allow Apple Music previews in this browser for 6 months? Apple may use cookies and collect device and listening data."
                : "Apple may use cookies and collect device and listening data to run and improve its player."}{" "}
            <a
                className={css.privacy}
                href="https://www.apple.com/legal/privacy/data/en/apple-music-web/"
                target="_blank"
                rel="noopener noreferrer"
            >
                {compact ? "Privacy" : "Apple Music privacy"}
            </a>
        </p>
    );
}

export function StorageWarning() {
    return (
        <p role="status">
            Couldn’t save this choice in your browser. It applies only until you
            reload this page.
        </p>
    );
}

export function PreviewPreference() {
    const { choice, temporary } = usePreviewChoice();
    const id = useId();
    return (
        <fieldset aria-describedby={id}>
            <legend className="sr-only">Apple Music previews</legend>
            <div id={id}>
                <PreviewNotice />
                <p>
                    Allow or block the embedded player for six months in this
                    browser. You can still open links to Apple Music when
                    previews are blocked. “Ask next time” clears your choice.
                </p>
            </div>
            <div className="ui-options">
                {(["ask", "block", "allow"] as const).map((value) => (
                    <label key={value}>
                        <input
                            type="radio"
                            name={id}
                            value={value}
                            checked={choice === value}
                            onChange={() => setPreviewChoice(value)}
                        />
                        {value === "ask"
                            ? "Ask next time"
                            : value === "allow"
                              ? "Allow"
                              : "Block"}
                    </label>
                ))}
            </div>
            {temporary && <StorageWarning />}
        </fieldset>
    );
}

"use client";
import { useId, useRef, useState } from "react";
import { Button } from "./controls";

export function CopyValue({
    label,
    value,
    action = "Copy address",
}: {
    label: string;
    value: string;
    action?: string;
}) {
    const id = useId();
    const text = useRef<HTMLSpanElement>(null);
    const [status, setStatus] = useState("");
    async function copy() {
        try {
            await navigator.clipboard.writeText(value);
            setStatus("Copied");
        } catch {
            // HTTP and restricted browsers may not offer clipboard access.
            if (text.current) {
                text.current.focus();
                const range = document.createRange();
                range.selectNodeContents(text.current);
                const selection = window.getSelection();
                selection?.removeAllRanges();
                selection?.addRange(range);
            }
            setStatus("Copy the selected text manually.");
        }
    }
    return (
        <div className="ui-copy">
            <strong id={id}>{label}</strong>
            <span
                className="ui-field"
                aria-labelledby={id}
                role="group"
                tabIndex={0}
                dir="ltr"
                ref={text}
            >
                {value}
            </span>
            <Button tone="secondary" onClick={copy} aria-describedby={id}>
                {action}
            </Button>
            <span role="status">{status}</span>
        </div>
    );
}

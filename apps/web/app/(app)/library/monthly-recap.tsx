"use client";

import { useEffect, useState } from "react";
import { CoverArt } from "../_components/primitives";
import { request } from "../albums/[mbid]/album-client";
import { dateLabel } from "../albums/[mbid]/album-data";
import { Modal } from "../albums/[mbid]/album-primitives";
import css from "./library.module.css";

type Highlight = {
    first: boolean;
    at: string;
    id: string;
    title: string;
    artist: string;
    cover: string | null;
    excerpt: string | null;
};
type Recap = { months: string[]; month?: string; records: Highlight[] };

function monthLabel(value: string) {
    return new Date(value + "-01T00:00:00Z").toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
    });
}

function label(record: Highlight) {
    return (
        (record.first ? "First logged" : "Played again") +
        " · " +
        dateLabel(record.at)
    );
}

export function MonthlyRecap({ close }: { close: () => void }) {
    const [month, setMonth] = useState("");
    const [recap, setRecap] = useState<Recap>();
    const [selected, setSelected] = useState("");
    const [message, setMessage] = useState("");
    const [error, setError] = useState(false);

    useEffect(() => {
        const ctl = new AbortController();
        const path =
            "users/me/collection/recap" + (month ? "?month=" + month : "");
        request<Recap>(path, "GET", undefined, ctl.signal)
            .then((data) => {
                if (!ctl.signal.aborted) setRecap(data);
            })
            .catch(() => {
                if (!ctl.signal.aborted) setError(true);
            });
        return () => ctl.abort();
    }, [month]);

    const records = recap?.records ?? [];
    const excerpts = records.filter(
        (r, i) => r.excerpt && records.findIndex((v) => v.id === r.id) === i,
    );
    const quote = excerpts.find((r) => r.id === selected);
    async function copy() {
        if (!recap?.month) return;
        const lines = [
            monthLabel(recap.month) + " in records",
            ...records.map((r) => label(r) + "\n" + r.title + " — " + r.artist),
        ];
        if (quote)
            lines.push("“" + quote.excerpt + "” — My review of " + quote.title);
        try {
            await navigator.clipboard.writeText(lines.join("\n\n"));
            setMessage("Copied. Paste it wherever you want to share.");
        } catch {
            setMessage("Couldn’t copy. Select the text to copy it manually.");
        }
    }

    return (
        <Modal label="A month in records" close={close}>
            <div className={css.recap}>
                <h2>A month in records</h2>
                <p className="text-body text-muted">
                    Private to you. Copy the highlights to share them. Private
                    notes stay in your diary.
                </p>
                {error ? (
                    <p role="alert">
                        Couldn’t load your recap. Close and try again.
                    </p>
                ) : !recap ? (
                    <p role="status">Reading your diary…</p>
                ) : !records.length ? (
                    <p>No listens logged for this month.</p>
                ) : (
                    <>
                        <label className="flex-wrap items-center gap-3">
                            Month
                            <select
                                className="min-h-11 max-w-full rounded-control border border-edge bg-surface px-3 text-base"
                                value={month || recap.month}
                                onChange={(e) => {
                                    setMessage("");
                                    setSelected("");
                                    setError(false);
                                    setMonth(e.target.value);
                                }}
                            >
                                {recap.months.map((m) => (
                                    <option value={m} key={m}>
                                        {monthLabel(m)}
                                    </option>
                                ))}
                            </select>
                        </label>
                        {month && recap.month !== month ? (
                            <p role="status">Reading your diary…</p>
                        ) : (
                            <>
                                {records.map((r) => (
                                    <div
                                        key={String(r.first)}
                                        className="flex items-center gap-4"
                                    >
                                        <CoverArt
                                            src={r.cover}
                                            title={r.title}
                                            alt=""
                                            seed={r.id}
                                            size={62}
                                        />
                                        <div className="min-w-0">
                                            <div className="text-caption text-muted">
                                                {label(r)}
                                            </div>
                                            <strong className="block">
                                                {r.title}
                                            </strong>
                                            {r.artist}
                                        </div>
                                    </div>
                                ))}
                                {excerpts.length > 0 && (
                                    <fieldset className="min-w-0 border-t border-line">
                                        <legend className="pr-2 font-medium">
                                            Include a review excerpt?
                                        </legend>
                                        <label className="items-center gap-2">
                                            <input
                                                type="radio"
                                                name="excerpt"
                                                checked={!selected}
                                                onChange={() => {
                                                    setMessage("");
                                                    setSelected("");
                                                }}
                                            />
                                            No excerpt
                                        </label>
                                        {excerpts.map((r) => (
                                            <label
                                                key={r.id}
                                                className="items-start gap-2 py-2"
                                            >
                                                <input
                                                    className="mt-1 shrink-0"
                                                    type="radio"
                                                    name="excerpt"
                                                    checked={selected === r.id}
                                                    onChange={() => {
                                                        setMessage("");
                                                        setSelected(r.id);
                                                    }}
                                                />
                                                <span className="min-w-0">
                                                    “{r.excerpt}”{" "}
                                                    <span className="text-muted">
                                                        — My review of {r.title}
                                                    </span>
                                                </span>
                                            </label>
                                        ))}
                                    </fieldset>
                                )}
                                <button
                                    className={css.primary + " justify-center"}
                                    onClick={copy}
                                >
                                    Copy recap as text
                                </button>
                                {message && <p role="status">{message}</p>}
                            </>
                        )}
                    </>
                )}
            </div>
        </Modal>
    );
}

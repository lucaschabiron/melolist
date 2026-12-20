"use client";
import { useConfirmation } from "../_ui/confirmation";

import { useState } from "react";
import { Appearance } from "../appearance";
import { records } from "../welcome/featured";
import { STATUSES } from "../lib/library-status";
import { Avatar, CoverArt } from "../_ui/artwork";
import { Button, EmptyState, RetryNotice, Switch } from "../_ui/controls";
import { CopyValue } from "../_ui/copy-value";
import { DialogForm, Modal } from "../_ui/dialog";
import { Field } from "../_ui/field";
import { StatusGlyph } from "../_ui/icons";
import {
    MusicHeader,
    RatingButton,
    ReleaseCredit,
    ViewSwitch,
} from "../_ui/music";
import { MusicSearchInput } from "../_ui/music-search";
import { RatingEditor } from "../_ui/rating";
import css from "./examples.module.css";

const featured = records[0]!;
const jacket = (slug: string) => "/records/" + slug + ".webp";

export function MusicExample() {
    const [rating, setRating] = useState<number | null>(8.5);
    const [favorite, setFavorite] = useState(false);
    const [modal, open] = useState<"rating" | "note" | null>(null);
    const [note, setNote] = useState("");
    const [draft, setDraft] = useState("");
    const close = () => open(null);
    const { ask, confirmation } = useConfirmation();
    function dismissNote() {
        if (draft.trim() === note) return close();
        ask({
            title: "Discard note changes?",
            message: "Your edits to this example note will be lost.",
            cancel: "Keep editing",
            confirm: "Discard changes",
            onConfirm: close,
        });
    }
    const error =
        draft.length > 80
            ? "Keep your note to 80 characters or fewer."
            : undefined;

    return (
        <MusicHeader compact id="music">
            <CoverArt
                src={jacket(featured.slug)}
                title={featured.title}
                seed={featured.slug}
                priority
            />
            <div>
                <p className="text-caption text-muted">
                    Album · {featured.year}
                </p>
                <h2 className="ui-music-title">{featured.title}</h2>
                <p className="ui-artist-credit">{featured.artist}</p>
                {note && (
                    <p className="mt-4" role="status">
                        {note}
                    </p>
                )}
            </div>
            <div className="ui-music-actions">
                <RatingButton
                    kind="album"
                    rating={rating}
                    onClick={() => open("rating")}
                />
                <Button
                    aria-haspopup="dialog"
                    onClick={() => {
                        setDraft(note);
                        open("note");
                    }}
                >
                    {note ? "Edit note" : "Add note"}
                </Button>
                <Button
                    tone="quiet"
                    aria-pressed={favorite}
                    onClick={() => setFavorite(!favorite)}
                >
                    <StatusGlyph kind="loved" filled={favorite} /> Favorite
                </Button>
            </div>
            {modal === "rating" && (
                <RatingEditor
                    title={featured.title}
                    initial={rating}
                    close={close}
                    save={async (value) => setRating(value)}
                />
            )}
            {confirmation}
            {modal === "note" && (
                <Modal label="Example note" close={dismissNote}>
                    <DialogForm
                        busy={false}
                        notice="This example stays on this page."
                        onSave={() => {
                            if (!error) {
                                setNote(draft.trim());
                                close();
                            }
                        }}
                        actions={
                            <>
                                <Button tone="quiet" onClick={dismissNote}>
                                    Cancel
                                </Button>
                                <Button
                                    type="submit"
                                    tone={
                                        note && !draft.trim()
                                            ? "danger"
                                            : "primary"
                                    }
                                    disabled={!!error || draft.trim() === note}
                                >
                                    {note && !draft.trim()
                                        ? "Clear note"
                                        : "Save note"}
                                </Button>
                            </>
                        }
                    >
                        <h2>Example note</h2>
                        <Field
                            name="note"
                            label="Private note"
                            autoComplete="off"
                            data-initial-focus
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                            error={error}
                            hint={draft.length + " / 80 characters"}
                        />
                    </DialogForm>
                </Modal>
            )}
        </MusicHeader>
    );
}

const states = ["Loaded", "Loading", "Empty", "Error"] as const;
export function LibraryExample() {
    const [state, setState] = useState<(typeof states)[number]>("Loaded");
    const [list, setList] = useState(false);
    const [query, search] = useState("");
    const [art, showArt] = useState(true);
    const matches = records
        .slice(1, 7)
        .filter(({ title, artist }) =>
            (title + " " + artist)
                .toLowerCase()
                .includes(query.trim().toLowerCase()),
        );
    return (
        <section
            id="library"
            className={css.section}
            aria-labelledby="sample-records"
        >
            <div className={css.row}>
                <h2 id="sample-records" className="ui-panel-title">
                    Library
                </h2>
                <div className={css.filter}>
                    <MusicSearchInput
                        className="ui-field"
                        aria-label="Filter sample records"
                        placeholder="Artist or album…"
                        value={query}
                        onChange={(e) => {
                            setState("Loaded");
                            search(e.target.value);
                        }}
                    />
                    <ViewSwitch list={list} onChange={setList} />
                </div>
            </div>
            <div
                className="ui-tabs mt-3"
                role="group"
                aria-label="Example state"
            >
                {states.map((item) => (
                    <button
                        type="button"
                        key={item}
                        aria-pressed={item === state}
                        onClick={() => setState(item)}
                    >
                        {item}
                    </button>
                ))}
            </div>
            {state === "Error" ? (
                <RetryNotice onRetry={() => setState("Loaded")}>
                    Couldn’t load your library.
                </RetryNotice>
            ) : state === "Loading" ? (
                <div className="my-6" role="status">
                    <Button disabled aria-busy="true">
                        Loading albums…
                    </Button>
                </div>
            ) : state === "Empty" ? (
                <EmptyState
                    title="No albums yet"
                    action={
                        <Button
                            tone="secondary"
                            onClick={() => setState("Loaded")}
                        >
                            Show sample albums
                        </Button>
                    }
                >
                    Your rated albums will appear here.
                </EmptyState>
            ) : matches.length ? (
                <ul className={css.records} data-list={list}>
                    {matches.map(({ slug, title, artist }) => (
                        <li key={slug}>
                            <CoverArt
                                src={art ? jacket(slug) : null}
                                title={title}
                                alt=""
                                seed={slug}
                            />
                            <ReleaseCredit
                                title={title}
                                artist={artist}
                                mbid={null}
                                artistMbid={null}
                            />
                        </li>
                    ))}
                </ul>
            ) : (
                <EmptyState
                    title="No matches"
                    action={
                        <Button tone="secondary" onClick={() => search("")}>
                            Clear search
                        </Button>
                    }
                >
                    Try another title or artist.
                </EmptyState>
            )}
            <div className={css.row}>
                <span id="show-artwork" className="text-body">
                    Show cover art
                </span>
                <Switch
                    aria-labelledby="show-artwork"
                    checked={art}
                    onClick={() => showArt(!art)}
                />
            </div>
        </section>
    );
}

const roles = [
    "canvas",
    "surface",
    "saffron",
    "tint",
    "ink",
    "muted",
    "action",
    "action-hover",
    "on-action",
    "track",
    "love",
    "danger",
    "line",
    "edge",
];

function Measurements() {
    return (
        <details className={css.measurements}>
            <summary>Type, spacing and shape</summary>
            <div className={css.columns}>
                <dl>
                    {[
                        ["page", "Your library"],
                        ["section", "Latest reviews"],
                        ["panel", "Tracklist"],
                        ["review", "A record for Sunday mornings."],
                        ["input", "Find music"],
                        ["body", "Listen on"],
                        ["label", "Your rating"],
                        ["caption", "Album · 2007"],
                    ].map(([size, label]) => (
                        <div key={size}>
                            <dt>--text-{size}</dt>
                            <dd
                                style={{ fontSize: "var(--text-" + size + ")" }}
                            >
                                {label}
                            </dd>
                        </div>
                    ))}
                </dl>
                <dl>
                    {[1, 2, 3, 4, 6, 8, 12].map((step) => (
                        <div key={step}>
                            <dt>--spacing-{step}</dt>
                            <dd>
                                <span
                                    style={{
                                        width: "var(--spacing-" + step + ")",
                                    }}
                                />
                                {step * 4} px
                            </dd>
                        </div>
                    ))}
                    {["cover", "control", "dialog"].map((shape) => (
                        <div key={shape}>
                            <dt>--radius-{shape}</dt>
                            <dd>
                                <span
                                    className={css.shape}
                                    style={{
                                        borderRadius:
                                            "var(--radius-" + shape + ")",
                                    }}
                                />
                                {shape}
                            </dd>
                        </div>
                    ))}
                </dl>
            </div>
        </details>
    );
}

export function Foundations() {
    const [selected, select] = useState("action");
    return (
        <section id="foundations" className={css.section}>
            <div className={css.columns}>
                <div>
                    <h2 className="ui-panel-title">Liner Notes</h2>
                    <p className="text-body">
                        Geist for titles, controls and body copy.
                    </p>
                    <p className="ui-artist-credit mt-3">Instrument Serif</p>
                    <p className="text-caption text-muted mt-2">
                        Artist credits and excerpts · 0.0 – 10.0
                    </p>
                </div>
                <Appearance />
            </div>
            <h3 className="ui-panel-title">Color roles</h3>
            <div className={css.colors} role="group" aria-label="Color roles">
                {roles.map((role) => (
                    <button
                        type="button"
                        key={role}
                        aria-pressed={selected === role}
                        onClick={() => select(role)}
                    >
                        <span
                            style={{
                                backgroundColor: "var(--color-" + role + ")",
                            }}
                        />
                        {role}
                    </button>
                ))}
            </div>
            <CopyValue
                key={selected}
                label="CSS variable"
                value={"var(--color-" + selected + ")"}
                action="Copy token"
            />
            <Measurements />
            <h3 className="ui-panel-title">People and listening status</h3>
            <div className={css.status}>
                <Avatar
                    seed="Sam Lee"
                    name="Sam Lee"
                    imageUrl={null}
                    size={44}
                />
                <CoverArt
                    seed="R"
                    portrait
                    src={null}
                    title="Radiohead"
                    size={44}
                />
                {STATUSES.map(({ label, id }) => (
                    <span key={id}>
                        <StatusGlyph kind={id} size={18} />
                        {label}
                    </span>
                ))}
            </div>
        </section>
    );
}

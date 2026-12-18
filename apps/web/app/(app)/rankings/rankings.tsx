"use client";
import { roundChanges, headlineMove } from "./round-changes";
import { trackAction } from "../../lib/umami";

import { type KeyboardEvent, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSession } from "../../lib/auth-client";
import {
    limits,
    nextPair,
    rank,
    sessionSize as maxSessionSize,
    type Board,
    type Kind,
    type Command,
    type Row,
} from "@melolist/api/rankings";
import { CoverArt, Icon } from "../_components/primitives";
import { request } from "../albums/[mbid]/album-client";
import { Modal } from "../albums/[mbid]/album-primitives";
import { art, byline, Standing, label } from "./list";
import css from "./rankings.module.css";

function Choice({
    row,
    kind,
    pick,
    disabled,
}: {
    row: Row;
    kind: Kind;
    pick: () => void;
    disabled: boolean;
}) {
    return (
        <button
            className={css.choice}
            onClick={pick}
            aria-disabled={disabled}
            aria-label={"Choose " + row.title + " by " + row.artist}
        >
            <CoverArt
                key={row.id}
                priority
                sizes="(max-width:690px) 43vw, 300px"
                src={art(row.cover)}
                title={row.title}
                seed={row.id}
                radius={2}
                className={css.jacket}
            />
            <strong title={row.title}>{row.title}</strong>
            <small title={byline(row, kind)}>{byline(row, kind)}</small>
        </button>
    );
}
function updated(board: Board, command: Command, revision: number): Board {
    if (command.action === "share")
        return { ...board, shareLimit: command.limit, revision };
    const history =
        command.action === "undo"
            ? board.history.slice(0, -1)
            : [...board.history, command];
    return { ...board, revision, history };
}

export function Rankings({ initial }: { initial: Board }) {
    const { data: session } = useSession();
    const [copied, setCopied] = useState(false);
    const [board, setBoard] = useState(initial);
    const { entries, kind, history, shareLimit } = board;
    const [limit, setLimit] = useState(100);
    const [query, setQuery] = useState("");
    const [visible, setVisible] = useState(15);
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const lock = useRef(false);
    const [previous, setPrevious] = useState<Map<string, number>>(new Map());
    const [finished, setFinished] = useState(false);
    const [moving, setMoving] = useState<Row | null>(null);
    const [sharing, setSharing] = useState(false);
    const [scope, setScope] = useState(0);
    const rows = useMemo(() => rank(entries, history), [entries, history]);
    const pair = useMemo(
        () => nextPair(rows, history, limit),
        [rows, history, limit],
    );
    const available = rows.filter((r) => !r.manual).length;
    const sessionSize = Math.max(
        1,
        Math.min(maxSessionSize, (available * (available - 1)) / 2),
    );
    const profileLink =
        session?.user.username && shareLimit
            ? "/profile/" +
              encodeURIComponent(session.user.username) +
              "?tab=rankings&kind=" +
              kind
            : null;
    const rounds = history.filter((e) => "otherId" in e);
    const votes = rounds.filter((e) => e.action !== "skip").length;
    const progress = finished ? sessionSize : rounds.length % sessionSize;
    const changes = useMemo(
        () =>
            finished ? roundChanges(entries, history, rows, sessionSize) : [],
        [finished, entries, history, rows, sessionSize],
    );
    const move = headlineMove(changes);
    const feature = move ? rows[move.to - 1] : rows[0];
    const term = query.trim().toLowerCase();
    const results = term
        ? rows.filter((r) =>
              [r.title, r.artist, r.album].some((s) =>
                  s.toLowerCase().includes(term),
              ),
          )
        : rows.slice(0, limit || rows.length);
    const blocked = busy || !!error;
    const modal = !!moving || sharing;
    function close() {
        setSharing(false);
        setCopied(false);
        setMoving(null);
    }
    async function load(next: Kind) {
        if (lock.current) return;
        lock.current = true;
        setBusy(true);
        try {
            const data = await request<Board>("users/me/rankings/" + next);
            setBoard(data);
            setPrevious(new Map());
            setMessage("");
            setQuery("");
            setVisible(15);
            setFinished(false);
            setError("");
            close();
            window.history.replaceState(
                null,
                "",
                "/rankings" + (next === "tracks" ? "?kind=tracks" : ""),
            );
        } catch {
            setError("Couldn’t load your ranking. Please try again.");
        } finally {
            lock.current = false;
            setBusy(false);
        }
    }
    async function save(command: Command) {
        if (lock.current || error) return;
        lock.current = true;
        setBusy(true);
        try {
            const result = await request<{ revision: number }>(
                "users/me/rankings/" + kind,
                "POST",
                { revision: board.revision, command },
            );
            if (command.action === "win" || command.action === "tie")
                trackAction("duel-voted");
            const next = updated(board, command, result.revision);
            setBoard(next);
            close();
            if (command.action === "share") {
                setMessage(
                    command.limit
                        ? "Your profile now shows your top " +
                              command.limit +
                              " " +
                              kind +
                              "."
                        : "This ranking is private.",
                );
                return;
            }
            const before = new Map(rows.map((r) => [r.id, r.rank]));
            setPrevious(before);
            const complete =
                "otherId" in command && (rounds.length + 1) % sessionSize === 0;
            setFinished(complete);
            if (complete) {
                setMessage("");
                return;
            }
            if (command.action === "win" || command.action === "move") {
                const winner = rank(entries, next.history).find(
                    (r) => r.id === command.itemId,
                )!;
                const from = before.get(winner.id);
                setMessage(
                    winner.title +
                        " · " +
                        (command.action === "move"
                            ? "Fixed at #" + winner.rank
                            : from === winner.rank
                              ? "Stays at #" + winner.rank
                              : "#" + from + " → #" + winner.rank),
                );
            } else if (command.action === "release")
                setMessage("Position now follows your duels.");
            else if (command.action === "undo")
                setMessage("Last action undone.");
            else
                setMessage(
                    command.action === "tie"
                        ? "Tie saved."
                        : "Skipped. No change to your ranking.",
                );
        } catch (e) {
            close();
            setError(
                e instanceof Error && e.message.includes("409")
                    ? "Your ranking changed in another tab or your library changed."
                    : "Couldn’t confirm the save. Reload to check your latest ranking.",
            );
        } finally {
            setBusy(false);
            lock.current = false;
        }
    }
    function choose(side: 0 | 1) {
        if (!pair || finished || blocked || modal) return;
        void save({
            action: "win",
            itemId: pair[side].id,
            otherId: pair[side === 0 ? 1 : 0].id,
        });
    }
    function duelKey(e: KeyboardEvent<HTMLElement>) {
        if (
            e.repeat ||
            e.altKey ||
            e.ctrlKey ||
            e.metaKey ||
            modal ||
            blocked ||
            (e.target instanceof HTMLElement &&
                e.target.closest(
                    "input,textarea,select,[contenteditable=true]",
                ))
        )
            return;
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            if (!pair || finished) return;
            e.preventDefault();
            choose(e.key === "ArrowLeft" ? 0 : 1);
        }
        if (e.key.toLowerCase() === "z" && history.length) {
            e.preventDefault();
            void save({ action: "undo" });
        }
    }
    const undo = (
        <button
            onClick={() => save({ action: "undo" })}
            disabled={blocked || !history.length}
        >
            <Icon name="rotate" size={16} /> Undo
        </button>
    );
    return (
        <main className={css.page}>
            <header className={css.hero}>
                <h1 className="index-title">Your rankings</h1>
                <nav className={css.tabs} aria-label="Ranking type">
                    {(["albums", "tracks"] as const).map((k) => (
                        <button
                            key={k}
                            aria-pressed={kind === k}
                            disabled={busy}
                            onClick={() => {
                                if (k !== kind) void load(k);
                            }}
                        >
                            {label(k)}
                        </button>
                    ))}
                </nav>
            </header>
            {error && (
                <div role="alert" className={css.alert}>
                    {error}{" "}
                    <button
                        className={css.text}
                        disabled={busy}
                        onClick={() => load(kind)}
                    >
                        Reload
                    </button>
                </div>
            )}
            <div className={css.columns}>
                <article
                    className={css.duels}
                    aria-busy={busy}
                    onKeyDown={duelKey}
                    aria-label="Duel controls"
                >
                    {pair && !finished ? (
                        <>
                            <div className={css.line}>
                                <h2>Which do you prefer?</h2>
                                <span>
                                    Duel {progress + 1} / {sessionSize}
                                </span>
                            </div>
                            <p className={css.meta}>
                                Choose a cover. Your ratings stay the same.
                            </p>
                            <div className={css.meter} aria-hidden>
                                {Array.from({ length: sessionSize }, (_, i) => (
                                    <i key={i} data-done={i < progress} />
                                ))}
                            </div>
                            <div className={css.pair}>
                                <Choice
                                    row={pair[0]}
                                    kind={kind}
                                    pick={() => choose(0)}
                                    disabled={blocked}
                                />
                                <em className="editorial">vs</em>
                                <Choice
                                    row={pair[1]}
                                    kind={kind}
                                    pick={() => choose(1)}
                                    disabled={blocked}
                                />
                            </div>
                            <div className={css.actions}>
                                {undo}
                                <button
                                    className={css.tie}
                                    disabled={blocked}
                                    onClick={() =>
                                        save({
                                            action: "tie",
                                            itemId: pair[0].id,
                                            otherId: pair[1].id,
                                        })
                                    }
                                >
                                    I like both equally
                                </button>
                                <button
                                    disabled={blocked}
                                    onClick={() =>
                                        save({
                                            action: "skip",
                                            itemId: pair[0].id,
                                            otherId: pair[1].id,
                                        })
                                    }
                                >
                                    Skip <Icon name="chev-right" size={15} />
                                </button>
                            </div>
                        </>
                    ) : finished && feature ? (
                        <section className={css.end} aria-live="polite">
                            <CoverArt
                                src={art(feature.cover)}
                                title={feature.title}
                                alt=""
                                seed={feature.id}
                                radius={2}
                                size={148}
                            />
                            <h2>
                                {!move
                                    ? "Your order stayed the same"
                                    : move.from > 10 && move.to <= 10
                                      ? "New in your top ten"
                                      : move.to === 1
                                        ? "Your new number one"
                                        : "Your biggest move"}
                            </h2>
                            <p>
                                <strong>{feature.title}</strong> by{" "}
                                {feature.artist}
                                {move ? (
                                    <>
                                        {" "}
                                        · #{move.from} → #{move.to}
                                    </>
                                ) : (
                                    " is still your #1."
                                )}
                            </p>
                            {changes.length > 0 && (
                                <details className={css.changes}>
                                    <summary>
                                        View changes ({changes.length})
                                    </summary>
                                    <ul>
                                        {changes.map((change) => (
                                            <li key={change.id}>
                                                {change.title} · #{change.from}{" "}
                                                → #{change.to}
                                                {change.from > 10 &&
                                                    change.to <= 10 &&
                                                    " · Entered your top 10"}
                                            </li>
                                        ))}
                                    </ul>
                                </details>
                            )}
                            <div className={css.actions}>
                                <Link href="/library" className={css.primary}>
                                    Done
                                </Link>
                                {undo}
                                <button
                                    disabled={blocked}
                                    onClick={() => {
                                        setFinished(false);
                                        setMessage("");
                                    }}
                                >
                                    Continue{" "}
                                    <Icon name="chev-right" size={15} />
                                </button>
                            </div>
                        </section>
                    ) : (
                        <section className={css.empty}>
                            <h2>
                                {rows.length < 2
                                    ? "Ready when you are"
                                    : "Positions are fixed"}
                            </h2>
                            {rows.length < 2 ? (
                                <>
                                    <p>
                                        {kind === "albums"
                                            ? "Mark at least two releases as listened to start comparing them."
                                            : "Your listened albums need at least two different tracks. Open an album to load its tracklist."}
                                    </p>
                                    <Link
                                        className={css.primary}
                                        href="/library"
                                    >
                                        Open library
                                    </Link>
                                </>
                            ) : (
                                <>
                                    <p>
                                        Release a fixed position in the list to
                                        leave at least two choices for duels.
                                    </p>
                                    {undo}
                                </>
                            )}
                        </section>
                    )}
                    <p className={css.feedback} role="status">
                        {message}
                    </p>
                    {board.pending > 0 && (
                        <p className={css.pending}>
                            {board.pending}{" "}
                            {board.pending === 1 ? "album has" : "albums have"}{" "}
                            no tracklist yet. Open them in your{" "}
                            <Link href="/library">library</Link> to load their
                            tracks.
                        </p>
                    )}
                    <details>
                        <summary>How are these ranked?</summary>
                        <p>
                            Your ratings set the starting order. Unrated {kind}{" "}
                            start together. Duels help separate close calls and
                            give less compared {kind} a chance. A tie counts
                            equally for both. Skipping adds no votes.
                        </p>
                        <p>
                            {kind === "tracks"
                                ? "Each recording appears once, using the main edition of listened albums plus tracks you rated on other editions."
                                : "All listened releases in your library qualify. Archived releases stay out."}{" "}
                            A manually placed item keeps its spot and sits out
                            duels until you release it.
                        </p>
                        <p>
                            While focused on a duel, use ← and → to choose or Z
                            to undo. Your progress saves after each choice.
                        </p>
                    </details>
                </article>
                <aside className={css.standings}>
                    <div className={css.line}>
                        <h2>Your top {kind}</h2>
                        <button
                            className={css.text}
                            disabled={blocked}
                            onClick={() => {
                                setScope(shareLimit);
                                setSharing(true);
                            }}
                        >
                            {shareLimit
                                ? "Top " + shareLimit + " on your profile"
                                : "Share"}{" "}
                            <Icon name="external" size={14} />
                        </button>
                    </div>
                    <p className={css.meta}>
                        {rows.length} {kind} ·{" "}
                        {votes
                            ? votes + " comparison" + (votes === 1 ? "" : "s")
                            : "Starting order"}{" "}
                        ·{" "}
                        {term
                            ? "Searching all"
                            : limit
                              ? "Showing top " + limit
                              : "Showing all"}
                        {!shareLimit && " · Private"}
                    </p>
                    {profileLink && (
                        <Link
                            className={css.text}
                            prefetch={false}
                            href={profileLink}
                        >
                            View on profile →
                        </Link>
                    )}
                    {!!rows.length && (
                        <>
                            <div className={css.tools}>
                                <label>
                                    <Icon name="search" size={16} />
                                    <input
                                        aria-label={"Search ranked " + kind}
                                        type="search"
                                        placeholder="Find a position"
                                        value={query}
                                        onChange={(e) => {
                                            setQuery(e.target.value);
                                            setVisible(15);
                                        }}
                                    />
                                </label>
                                <select
                                    aria-label="Ranking size"
                                    value={limit}
                                    onChange={(e) => {
                                        setLimit(Number(e.target.value));
                                        setVisible(15);
                                        setQuery("");
                                    }}
                                >
                                    {limits.map((n) => (
                                        <option key={n} value={n}>
                                            Top {n}
                                        </option>
                                    ))}
                                    <option value={0}>All</option>
                                </select>
                            </div>
                            {term && (
                                <p className={css.meta}>Searching all {kind}</p>
                            )}
                            <ol>
                                {results.slice(0, visible).map((r) => (
                                    <Standing
                                        key={r.id}
                                        kind={kind}
                                        row={r}
                                        move={() => setMoving(r)}
                                        disabled={blocked}
                                        delta={
                                            (previous.get(r.id) ?? r.rank) -
                                            r.rank
                                        }
                                    />
                                ))}
                            </ol>
                            {results.length === 0 && (
                                <p className={css.meta}>No matching {kind}.</p>
                            )}
                            {visible < results.length && (
                                <button
                                    className={css.more}
                                    onClick={() => setVisible((n) => n + 50)}
                                >
                                    Show more · {results.length - visible}{" "}
                                    remaining
                                </button>
                            )}
                        </>
                    )}
                </aside>
            </div>
            {moving && (
                <Modal label="Move to position" busy={busy} close={close}>
                    <form
                        className={css.form}
                        onSubmit={(e) => {
                            e.preventDefault();
                            void save({
                                action: "move",
                                itemId: moving.id,
                                position: Number(
                                    new FormData(e.currentTarget).get(
                                        "position",
                                    ),
                                ),
                            });
                        }}
                    >
                        <h2>Move to position</h2>
                        <p>
                            {moving.title} · #{moving.rank}
                        </p>
                        <label>
                            Position from 1 to {rows.length}
                            <input
                                autoFocus
                                type="number"
                                name="position"
                                min={1}
                                max={rows.length}
                                required
                                defaultValue={moving.rank}
                            />
                        </label>
                        <p>
                            This {kind === "albums" ? "album" : "track"} will
                            sit out duels until you release its position.
                        </p>
                        <div className={css.line}>
                            {moving.manual ? (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                        save({
                                            action: "release",
                                            itemId: moving.id,
                                        })
                                    }
                                >
                                    Release position
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={close}
                                >
                                    Cancel
                                </button>
                            )}
                            <button disabled={busy} className={css.primary}>
                                Fix position
                            </button>
                        </div>
                    </form>
                </Modal>
            )}
            {sharing && (
                <Modal label="Profile visibility" busy={busy} close={close}>
                    <div className={css.form}>
                        <h2>Share your top {kind}</h2>
                        <label>
                            Show on my profile
                            <select
                                value={scope}
                                onChange={(e) =>
                                    setScope(Number(e.target.value))
                                }
                            >
                                <option value={0}>Only me</option>
                                {limits.map((n) => (
                                    <option key={n} value={n}>
                                        Top {n}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <p>
                            Changing your local display limit doesn’t affect
                            sharing. Anyone who can view your profile can see
                            the selected list as it changes. Your duel history
                            stays private.
                        </p>
                        {profileLink && shareLimit === scope && (
                            <label>
                                Member link · Sign-in required
                                <input
                                    readOnly
                                    value={window.location.origin + profileLink}
                                    onFocus={(e) => e.target.select()}
                                />
                                {navigator.clipboard && (
                                    <button
                                        className={css.text}
                                        type="button"
                                        onClick={async () => {
                                            try {
                                                await navigator.clipboard.writeText(
                                                    window.location.origin +
                                                        profileLink,
                                                );
                                                setCopied(true);
                                            } catch {
                                                setCopied(false);
                                            }
                                        }}
                                    >
                                        {copied
                                            ? "Link copied"
                                            : "Copy member link"}
                                    </button>
                                )}
                            </label>
                        )}
                        <div className={css.line}>
                            <button disabled={busy} onClick={close}>
                                Cancel
                            </button>
                            <button
                                className={css.primary}
                                disabled={busy}
                                onClick={() =>
                                    save({ action: "share", limit: scope })
                                }
                            >
                                Save visibility
                            </button>
                        </div>
                    </div>
                </Modal>
            )}
        </main>
    );
}

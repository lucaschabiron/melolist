"use client";
import { rowPosition, restoreRow } from "../../_ui/list-position";
import { Main } from "../../_ui/page";
import { CoverArt } from "../../_ui/artwork";
import { PageTitle, Button, ActionLink, EmptyState } from "../../_ui/controls";
import { Modal } from "../../_ui/dialog";
import { Icon } from "../../_ui/icons";
import { roundChanges, headlineMove } from "./round-changes";
import {
    type Vote,
    DuelChoices,
    duelCommand,
    duelQuestion,
    saveRanking,
} from "./duel";

import {
    type KeyboardEvent,
    useCallback,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import Link from "next/link";
import { useSession } from "../../lib/auth-client";
import {
    limits,
    nextPair,
    rank,
    sessionSize as maxSessionSize,
    type Board,
    type Command,
    type Row,
} from "@melolist/api/rankings";

import { request } from "../albums/[mbid]/album-client";

import { art, Standing, label } from "./list";
import css from "./rankings.module.css";

export function Rankings({ initial }: { initial: Board }) {
    const { data: session } = useSession();
    const [copied, setCopied] = useState(false);
    const [board, setBoard] = useState(initial);
    const { entries, kind, history, shareLimit } = board;
    const standings = useRef<HTMLOListElement>(null);
    const owner = session?.user.id;
    const [limit, setLimit] = useState(100);
    const [query, setQuery] = useState("");
    const [visible, setVisible] = useState(15);
    // A search term belongs only to this visit and account, never the URL.
    useLayoutEffect(() => {
        if (!owner || window.history.state?.rankingRevision > board.revision)
            return;
        const saved = window.history.state?.rankingReturn;
        if (saved?.kind !== kind || saved.owner !== owner) return;
        setLimit(saved.limit);
        setQuery(saved.query);
        setVisible(saved.visible);
        const frame = requestAnimationFrame(() => {
            restoreRow(standings.current, saved);
            const next = { ...window.history.state };
            delete next.rankingReturn;
            window.history.replaceState(next, "");
        });
        return () => cancelAnimationFrame(frame);
    }, [kind, owner, board.revision]);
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
    const reload = useCallback(async () => {
        if (lock.current) return;
        lock.current = true;
        setBusy(true);
        try {
            const data = await request<Board>("users/me/rankings/" + kind);
            window.history.replaceState(
                { ...window.history.state, rankingRevision: data.revision },
                "",
            );
            setBoard(data);
            setPrevious(new Map());
            setMessage("");
            setFinished(false);
            setError("");
            close();
        } catch {
            setError("Couldn’t load your ranking. Please try again.");
        } finally {
            lock.current = false;
            setBusy(false);
        }
    }, [kind]);
    // The router can restore the original server snapshot on Back. Keep a
    // revision marker only, and fetch fresh rows when it predates a vote.
    useLayoutEffect(() => {
        if (window.history.state?.rankingRevision > initial.revision)
            void reload();
    }, [initial.revision, reload]);
    async function save(command: Command) {
        if (lock.current || error) return;
        lock.current = true;
        setBusy(true);
        try {
            const next = await saveRanking(board, command);
            window.history.replaceState(
                { ...window.history.state, rankingRevision: next.revision },
                "",
            );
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
    function choose(vote: Vote) {
        if (!pair || finished || blocked || modal) return;
        void save(duelCommand(pair, vote));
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
        <Main className={"ui-frame " + css.page}>
            <header>
                <PageTitle>Your rankings</PageTitle>
                <nav className="ui-tabs" aria-label="Ranking type">
                    {(["albums", "tracks"] as const).map((k) => (
                        <Link
                            key={k}
                            prefetch={false}
                            href={
                                k === "tracks"
                                    ? "/rankings?kind=tracks"
                                    : "/rankings"
                            }
                            aria-current={kind === k ? "page" : undefined}
                            aria-disabled={busy || undefined}
                            onNavigate={(e) => {
                                if (busy || k === kind) e.preventDefault();
                            }}
                        >
                            {label(k)}
                        </Link>
                    ))}
                </nav>
            </header>
            {error && (
                <div role="alert" className={css.alert}>
                    {error}{" "}
                    <button
                        className={css.text}
                        disabled={busy}
                        onClick={reload}
                    >
                        Reload
                    </button>
                </div>
            )}
            <div className={css.columns} data-empty={!rows.length || undefined}>
                <article
                    className={css.duels}
                    aria-busy={busy}
                    onKeyDown={duelKey}
                    aria-label="Duel controls"
                >
                    {pair && !finished ? (
                        <>
                            <div className={css.line}>
                                <h2>{duelQuestion}</h2>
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
                            <DuelChoices
                                pair={pair}
                                kind={kind}
                                disabled={blocked}
                                vote={choose}
                                undo={undo}
                            />
                        </>
                    ) : finished && feature ? (
                        <section className={css.end} aria-live="polite">
                            <CoverArt
                                src={art(feature.cover)}
                                title={feature.title}
                                alt=""
                                seed={feature.id}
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
                                <ActionLink href="/library" tone="primary">
                                    Done
                                </ActionLink>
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
                    ) : rows.length < 2 ? (
                        <EmptyState
                            title="Ready when you are"
                            action={
                                <ActionLink tone="primary" href="/library">
                                    Open library
                                </ActionLink>
                            }
                        >
                            {kind === "albums"
                                ? "Mark at least two releases as listened to start comparing them."
                                : "Your listened albums need at least two different tracks. Open an album to load its tracklist."}
                        </EmptyState>
                    ) : (
                        <EmptyState title="Positions are fixed" action={undo}>
                            Release a fixed position in the list to leave at
                            least two choices for duels.
                        </EmptyState>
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
                {rows.length > 0 && (
                    <aside
                        className={css.standings}
                        aria-label={"Your top " + kind}
                    >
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
                                    ? "Top " + shareLimit + " on profile"
                                    : "Show on profile"}{" "}
                                <Icon name="external" size={14} />
                            </button>
                        </div>
                        <p className={css.meta}>
                            {rows.length}{" "}
                            {rows.length === 1 ? kind.slice(0, -1) : kind} ·{" "}
                            {votes
                                ? votes +
                                  " comparison" +
                                  (votes === 1 ? "" : "s")
                                : "Starting order"}
                            {" · "}
                            {shareLimit
                                ? "Top " + shareLimit + " shared"
                                : "Private"}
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
                        <div className={css.tools}>
                            <label className={css.search}>
                                <Icon name="search" size={16} />
                                <input
                                    name="positionSearch"
                                    aria-label={"Find a position in " + kind}
                                    autoComplete="off"
                                    type="search"
                                    placeholder="Find a position"
                                    value={query}
                                    onChange={(e) => {
                                        setQuery(e.target.value);
                                        setVisible(15);
                                    }}
                                />
                            </label>
                            <label className={css.limit}>
                                Show
                                <select
                                    name="limit"
                                    value={limit}
                                    onChange={(e) => {
                                        setLimit(Number(e.target.value));
                                        setVisible(15);
                                    }}
                                >
                                    {limits.map((n) => (
                                        <option key={n} value={n}>
                                            Top {n}
                                        </option>
                                    ))}
                                    <option value={0}>All</option>
                                </select>
                            </label>
                        </div>
                        {term && (
                            <div className={css.line}>
                                <p className={css.meta} role="status">
                                    Searching all {kind} · {results.length}{" "}
                                    {results.length === 1 ? "match" : "matches"}
                                </p>
                                <Button
                                    tone="quiet"
                                    onClick={() => {
                                        setQuery("");
                                        setVisible(15);
                                    }}
                                >
                                    {limit
                                        ? "Back to top " + limit
                                        : "Back to list"}
                                </Button>
                            </div>
                        )}
                        <ol
                            ref={standings}
                            onClickCapture={(e) => {
                                const point = rowPosition(e);
                                if (owner && point)
                                    window.history.replaceState(
                                        {
                                            ...window.history.state,
                                            rankingReturn: {
                                                owner,
                                                kind,
                                                limit,
                                                visible,
                                                query,
                                                ...point,
                                            },
                                        },
                                        "",
                                    );
                            }}
                        >
                            {results.slice(0, visible).map((r) => (
                                <Standing
                                    key={r.id}
                                    kind={kind}
                                    row={r}
                                    move={() => setMoving(r)}
                                    disabled={blocked}
                                    delta={
                                        (previous.get(r.id) ?? r.rank) - r.rank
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
                                Show more · {results.length - visible} remaining
                            </button>
                        )}
                    </aside>
                )}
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
                                className="ui-field"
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
                                <Button
                                    tone="secondary"
                                    disabled={busy}
                                    onClick={() =>
                                        save({
                                            action: "release",
                                            itemId: moving.id,
                                        })
                                    }
                                >
                                    Release position
                                </Button>
                            ) : (
                                <Button
                                    tone="secondary"
                                    disabled={busy}
                                    onClick={close}
                                >
                                    Cancel
                                </Button>
                            )}
                            <Button disabled={busy} type="submit">
                                Fix position
                            </Button>
                        </div>
                    </form>
                </Modal>
            )}
            {sharing && (
                <Modal label="Profile visibility" busy={busy} close={close}>
                    <div className={css.form}>
                        <h2>Show on profile</h2>
                        <label>
                            Top {kind} visible on your profile
                            <select
                                name="profileLimit"
                                className="ui-field"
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
                            sharing. Only signed-in members who can see your
                            profile can view a shared ranking. On a private
                            profile, that means approved followers. Your duel
                            history stays private.
                        </p>
                        {profileLink && shareLimit === scope && (
                            <label>
                                Member link · Sign-in required
                                <input
                                    name="profileLink"
                                    className="ui-field"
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
                            <Button
                                tone="secondary"
                                disabled={busy}
                                onClick={close}
                            >
                                Cancel
                            </Button>
                            <Button
                                disabled={busy}
                                onClick={() =>
                                    save({ action: "share", limit: scope })
                                }
                            >
                                Save visibility
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}
        </Main>
    );
}

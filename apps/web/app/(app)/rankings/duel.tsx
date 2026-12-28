"use client";
import { MusicPreview, PreviewGroup } from "../../streaming/preview";
import { Icon } from "../../_ui/icons";
import { Button } from "../../_ui/controls";
import { CoverArt } from "../../_ui/artwork";
import { Modal } from "../../_ui/dialog";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    closePair,
    nextPair,
    rank,
    type Board,
    type Command,
    type Kind,
    type Row,
} from "@melolist/api/rankings";
import { trackAction } from "../../lib/analytics";

import { request } from "../albums/[mbid]/album-client";

import { art, byline } from "./list";
import css from "./rankings.module.css";

export const duelQuestion = "Which do you prefer?";
export type Vote = 0 | 1 | "tie" | "skip";

export function duelCommand(pair: [Row, Row], vote: Vote): Command {
    const right = vote === 1;
    return {
        action: typeof vote === "number" ? "win" : vote,
        itemId: pair[right ? 1 : 0].id,
        otherId: pair[right ? 0 : 1].id,
    };
}

export function DuelChoices({
    pair,
    kind,
    disabled,
    vote,
    undo,
}: {
    pair: [Row, Row];
    kind: Kind;
    disabled: boolean;
    vote: (choice: Vote) => void;
    undo?: ReactNode;
}) {
    return (
        <PreviewGroup
            scope={disabled ? "" : [kind, pair[0].id, pair[1].id].join(":")}
        >
            <div className={css.pair} data-preview-sources="">
                <Choice
                    row={pair[0]}
                    kind={kind}
                    pick={() => vote(0)}
                    disabled={disabled}
                />
                <em className="editorial">vs</em>
                <Choice
                    row={pair[1]}
                    kind={kind}
                    pick={() => vote(1)}
                    disabled={disabled}
                />
            </div>
            <div className={css.actions}>
                {undo}
                <Button
                    tone="secondary"
                    className={css.tie}
                    disabled={disabled}
                    onClick={() => vote("tie")}
                >
                    I like both equally
                </Button>
                <button
                    type="button"
                    disabled={disabled}
                    onClick={() => vote("skip")}
                >
                    Skip <Icon name="chev-right" size={15} />
                </button>
            </div>
        </PreviewGroup>
    );
}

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
        <div className={css.side}>
            <button
                className={css.choice}
                type="button"
                onClick={disabled ? undefined : pick}
                aria-disabled={disabled}
            >
                <CoverArt
                    key={row.id}
                    alt=""
                    priority
                    sizes="(max-width:690px) 43vw, 300px"
                    src={art(row.cover)}
                    title={row.title}
                    seed={row.id}
                    className={css.jacket}
                />
                <span className={css.caption}>
                    <span className="sr-only">Choose </span>
                    <strong title={row.title}>{row.title}</strong>{" "}
                    <small title={byline(row, kind)}>{byline(row, kind)}</small>
                </span>
            </button>
            <MusicPreview
                key={row.id}
                compact
                kind={kind === "albums" ? "album" : "track"}
                id={row.id}
                trackId={row.trackId}
                title={row.title}
                artist={row.artist}
                disabled={disabled}
            />
        </div>
    );
}
export async function saveRanking(
    board: Board,
    command: Command,
): Promise<Board> {
    const { revision } = await request<{ revision: number }>(
        "users/me/rankings/" + board.kind,
        "POST",
        { revision: board.revision, command },
    );
    if (command.action === "win" || command.action === "tie")
        trackAction("duel-voted");
    if (command.action === "share")
        return { ...board, shareLimit: command.limit, revision };
    const history =
        command.action === "undo"
            ? board.history.slice(0, -1)
            : [...board.history, command];
    return { ...board, revision, history };
}

export function QuickDuel({ batch }: { batch?: string[] }) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <button className={css.text} onClick={() => setOpen(true)}>
                {batch ? "Compare two albums" : "Try your first album duel"}
            </button>
            {open && <Duel batch={batch} close={() => setOpen(false)} />}
        </>
    );
}

// Load the private board only after an explicit request to compare.
function Duel({ batch, close }: { batch?: string[]; close: () => void }) {
    const router = useRouter();
    const [board, setBoard] = useState<Board>();
    const [result, setResult] = useState<Board>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    useEffect(() => {
        const controller = new AbortController();
        request<Board>(
            "users/me/rankings/albums",
            "GET",
            undefined,
            controller.signal,
        )
            .then((data) => {
                if (!controller.signal.aborted) setBoard(data);
            })
            .catch(() => {
                if (!controller.signal.aborted)
                    setError(
                        "Couldn’t load your ranking. Close and try again.",
                    );
            });
        return () => controller.abort();
    }, []);
    const pair = useMemo(() => {
        if (!board) return null;
        const rows = rank(board.entries, board.history);
        return closePair(rows, batch ?? []) ?? nextPair(rows, board.history);
    }, [board, batch]);
    async function choose(vote?: Vote) {
        if (!board || !pair || busy) return;
        setBusy(true);
        try {
            if (result) {
                setBoard(await saveRanking(result, { action: "undo" }));
                setResult(undefined);
            } else if (vote !== undefined) {
                setResult(await saveRanking(board, duelCommand(pair, vote)));
            }
        } catch {
            setError(
                "Couldn’t confirm the change. Open Rankings to check your latest order.",
            );
        } finally {
            setBusy(false);
        }
    }
    const positions = useMemo(
        () =>
            result
                ? new Map(
                      rank(result.entries, result.history).map((r) => [
                          r.id,
                          r.rank,
                      ]),
                  )
                : null,
        [result],
    );
    const finish = () => {
        close();
        if (result || error) router.refresh();
    };
    return (
        <Modal label="Album duel" close={finish} busy={busy}>
            <div className={css.quick}>
                {error ? (
                    <p role="alert">{error}</p>
                ) : !board ? (
                    <p role="status">Loading your albums…</p>
                ) : !pair ? (
                    <p>You need two listened albums without fixed positions.</p>
                ) : result ? (
                    <div role="status">
                        <h2>Your ranking</h2>
                        {pair
                            .slice()
                            .sort(
                                (a, b) =>
                                    b.rank -
                                    positions!.get(b.id)! -
                                    (a.rank - positions!.get(a.id)!),
                            )
                            .map((r) => {
                                const to = positions!.get(r.id);
                                return (
                                    <p key={r.id}>
                                        <strong>{r.title}</strong> ·{" "}
                                        {to === r.rank
                                            ? `Still #${to}`
                                            : `#${r.rank} → #${to}`}
                                    </p>
                                );
                            })}
                        <p>Your ratings stayed the same.</p>
                    </div>
                ) : (
                    <>
                        <h2>{duelQuestion}</h2>
                        {pair[0].rating !== null &&
                            pair[0].rating === pair[1].rating && (
                                <p>
                                    You rated both records{" "}
                                    {(pair[0].rating / 10).toFixed(1)}.
                                </p>
                            )}
                        <p>
                            Your ratings stay the same.{" "}
                            {board.shareLimit
                                ? "This can change your shared top " +
                                  board.shareLimit +
                                  "."
                                : "Your ranking is private."}
                        </p>
                        <DuelChoices
                            pair={pair}
                            kind="albums"
                            disabled={busy}
                            vote={choose}
                        />
                    </>
                )}
                <div className={css.actions}>
                    <button disabled={busy} onClick={finish}>
                        {result ? "Done" : "Close duel"}
                    </button>
                    {result && !error && (
                        <button disabled={busy} onClick={() => choose()}>
                            Undo
                        </button>
                    )}
                    {!busy && (
                        <Link href="/rankings" className={css.text}>
                            {result ? "Continue in Rankings" : "Open Rankings"}
                        </Link>
                    )}
                </div>
            </div>
        </Modal>
    );
}

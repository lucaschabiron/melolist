"use client";
import { useConfirmation } from "../../_ui/confirmation";
import { ActionLink, Button } from "../../_ui/controls";
import {
    reviewRows,
    selectedAlbums,
    type PreviousReview,
} from "./import-review";
import { Modal } from "../../_ui/dialog";
import { trackAction } from "../../lib/analytics";
import { useEffect, useState } from "react";
import Link from "next/link";
import { QuickDuel } from "../rankings/duel";
import { request } from "../albums/[mbid]/album-client";

import {
    decision,
    skipLabels,
    skippedRows,
    skipCounts,
    type Match,
    type PreviewRow,
} from "@melolist/api/imports";
import ui from "./settings.module.css";
import css from "./imports.module.css";

const path = "users/me/imports";
const date = (v: string) =>
    new Date(v).toLocaleDateString("en", { month: "short", day: "numeric" });
type Draft = {
    id: string;
    count: number;
    source: string;
    expiresAt: string;
    imported: number | null;
    hasBatch: boolean;
    skipSummary?: Record<string, number> | null;
};
type Inbox = { drafts: Draft[] };
function Summary({ counts }: { counts: Record<string, number> }) {
    return (
        <small>
            {Object.entries(skipLabels)
                .flatMap(([key, label]) =>
                    counts[key] ? [label + " (" + counts[key] + ")"] : [],
                )
                .join(" · ")}
        </small>
    );
}

function downloadSkipped(
    rows: PreviewRow[],
    skipped: ReturnType<typeof skippedRows>,
) {
    const data = skipped.map(({ index, reason }) => {
        const album = rows[index]!.album;
        return {
            ...album,
            row: index + 1,
            rating: album.rating === null ? null : album.rating / 10,
            reason: skipLabels[reason],
        };
    });
    const blob = new Blob(
        [JSON.stringify({ scale: 10, albums: data }, null, 2)],
        { type: "application/json" },
    );
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "melolist-skipped.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// Preserve the server's pending-first order and group numbered siblings within each section.
function orderedDrafts(drafts: Draft[]) {
    const groups = new Map<string, Draft[]>();
    for (const draft of drafts) {
        const batch = draft.source.match(/^(.+?)\s*\d+\s*\/\s*(\d+)\s*$/);
        const key = batch
            ? [draft.imported === null, batch[1], batch[2]].join("|")
            : draft.id;
        const group = groups.get(key) ?? [];
        group.push(draft);
        groups.set(key, group);
    }
    return Array.from(groups.values()).flatMap((group) =>
        group.sort((a, b) =>
            a.source.localeCompare(b.source, "en", { numeric: true }),
        ),
    );
}
function Instructions() {
    return (
        <section className={ui.section}>
            <h2>Import from an app</h2>
            <p>
                Let an app match your album list and ratings. You choose which
                matches to save here.
            </p>
            <ActionLink href="/settings?tab=apps" tone="quiet">
                Connect an app to import albums →
            </ActionLink>
            <details>
                <summary>How to import an album list</summary>
                <ol>
                    <li>
                        Give your assistant a list or export with album titles,
                        artists and optional ratings. Include the rating scale.
                    </li>
                    <li>
                        Ask it to match the albums in MeloList. Resolve
                        uncertain matches together, then open the review link.
                    </li>
                    <li>
                        Review the matches, then import the albums you select.
                    </li>
                </ol>
                <p>Example prompt</p>
                <blockquote>
                    Match this CSV in MeloList and ask me about uncertain
                    albums. My ratings are out of five. Put unrated albums in
                    Want to listen.
                </blockquote>
            </details>
        </section>
    );
}

type Hit = {
    mbid: string;
    title: string;
    artistCredit: string;
    firstReleaseDate: string | null;
    releaseType: string;
};
function Search({
    row,
    close,
    choose,
}: {
    row: PreviewRow;
    close: () => void;
    choose: (match: Match) => void;
}) {
    const [query, setQuery] = useState(row.album.title);
    const [hits, setHits] = useState<Hit[]>([]);
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        const ctl = new AbortController();
        const term = query.trim();
        const timer = setTimeout(async () => {
            if (term.length < 2) {
                setHits([]);
                setMessage("Enter at least two characters.");
                return;
            }
            setMessage("Searching…");
            setHits([]);
            try {
                const data = await request<{ releaseGroups: Hit[] }>(
                    "catalog/search/release-groups?q=" +
                        encodeURIComponent(term),
                    "GET",
                    undefined,
                    ctl.signal,
                );
                if (!ctl.signal.aborted) {
                    setHits(data.releaseGroups);
                    setMessage(
                        data.releaseGroups.length
                            ? ""
                            : "No matches. Try a different title or artist.",
                    );
                }
            } catch {
                if (!ctl.signal.aborted)
                    setMessage("Search failed. Try another query.");
            }
        }, 280);
        return () => {
            clearTimeout(timer);
            ctl.abort();
        };
    }, [query]);
    return (
        <Modal label="Find album" busy={busy} close={close}>
            <div className={css.search}>
                <h2>Find album</h2>
                <p>
                    {row.album.title} · {row.album.artist}
                </p>
                <input
                    className="ui-field"
                    name="albumSearch"
                    aria-label="Album search"
                    type="search"
                    value={query}
                    onChange={(e) => {
                        setQuery(e.target.value);
                        setHits([]);
                    }}
                />
                {message && <p role="status">{message}</p>}
                {hits.map((hit) => (
                    <button
                        key={hit.mbid}
                        disabled={busy}
                        onClick={async () => {
                            setBusy(true);
                            try {
                                choose(
                                    await request<Match>(
                                        path + "/match/" + hit.mbid,
                                    ),
                                );
                            } catch {
                                setMessage(
                                    "Couldn’t load that album. Try a different match.",
                                );
                                setBusy(false);
                            }
                        }}
                    >
                        <b>{hit.title}</b>
                        <small>
                            {[
                                hit.artistCredit,
                                hit.firstReleaseDate?.slice(0, 4),
                                hit.releaseType,
                            ]
                                .filter(Boolean)
                                .join(" · ")}
                        </small>
                    </button>
                ))}
                <button onClick={close} disabled={busy}>
                    Cancel
                </button>
            </div>
        </Modal>
    );
}

const score = (n: number) => String(n / 10) + "/10";
function Review({
    draft,
    finish,
    back,
}: {
    draft: Draft;
    finish: (count: number) => void;
    back: () => void;
}) {
    const [rows, setRows] = useState<PreviewRow[]>([]);
    const [selected, setSelected] = useState<number[]>([]);
    const [search, setSearch] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [attempt, retry] = useState<{ previous?: PreviousReview }>({});
    const [filter, setFilter] = useState<"all" | "issues" | "skipped">("all");
    const { issues, duplicates } = reviewRows(rows);
    useEffect(() => {
        const ctl = new AbortController();
        request<PreviewRow[]>(
            path + "/" + draft.id,
            "GET",
            undefined,
            ctl.signal,
        )
            .then((data) => {
                if (ctl.signal.aborted) return;
                setRows(data);
                setSelected(reviewRows(data, attempt.previous).initial);
            })
            .catch(() => {
                if (!ctl.signal.aborted) setError("Couldn’t load this draft.");
            });
        return () => ctl.abort();
    }, [draft.id, attempt]);
    const picks = selectedAlbums(rows, selected);
    const replacements = picks.filter((p) => p.replace).length;
    const skipped = skippedRows(rows, selected);
    const reasons = skipped.map((row) => row.reason);
    const { ask, confirmation } = useConfirmation();
    function reviewChanges() {
        if (!replacements) return void apply();
        ask({
            title: "Replace ratings?",
            message:
                "Import " +
                picks.length +
                (picks.length === 1
                    ? " album and replace "
                    : " albums and replace ") +
                replacements +
                (replacements === 1
                    ? " existing rating?"
                    : " existing ratings?") +
                " No diary entries or feed posts will be created.",
            cancel: "Keep reviewing",
            confirm: "Import and replace",
            onConfirm: () => void apply(),
        });
    }
    async function apply() {
        if (busy || !picks.length) return;
        setBusy(true);
        try {
            const result = await request<{ imported: number }>(
                path + "/" + draft.id + "/apply",
                "POST",
                { picks, revision: rows[0]?.revision, skipped: reasons },
            );
            if (result.imported > 0) trackAction("import-applied");
            finish(result.imported);
        } catch {
            setError(
                "Couldn’t confirm the import. Check your drafts and review the current matches before retrying.",
            );
            setBusy(false);
        }
    }
    return (
        <section className={ui.section}>
            {confirmation}
            <Button onClick={back} tone="quiet" disabled={busy}>
                ← All imports
            </Button>
            <h2>{draft.source}</h2>
            {error ? (
                <div role="alert">
                    {error}{" "}
                    <Button
                        tone="secondary"
                        onClick={() => {
                            // A failed reload has no rows of its own.
                            retry({
                                previous: rows.length
                                    ? { rows, picks }
                                    : attempt.previous,
                            });
                            setRows([]);
                            setFilter("all");
                            setSelected([]);
                            setError("");
                        }}
                    >
                        Reload matches
                    </Button>
                </div>
            ) : !rows.length ? (
                <p role="status">Matching albums…</p>
            ) : (
                <>
                    <div className={css.actions}>
                        <div role="status">
                            <strong>
                                {picks.length} of {rows.length} selected
                            </strong>
                            <small>
                                {replacements
                                    ? replacements +
                                      (replacements === 1
                                          ? " rating change · "
                                          : " rating changes · ")
                                    : "No ratings replaced · "}
                                {skipped.length} skipped
                            </small>
                        </div>
                        <Button
                            disabled={busy || !picks.length}
                            onClick={reviewChanges}
                        >
                            {busy
                                ? "Importing…"
                                : "Import " +
                                  picks.length +
                                  (picks.length === 1 ? " album" : " albums")}
                        </Button>
                        <small>
                            Rated albums count as listened and follow your
                            profile visibility. No diary entries or feed posts
                            are created.
                        </small>
                    </div>
                    <div
                        role="group"
                        aria-label="Filter import rows"
                        className={"ui-tabs " + css.filters}
                    >
                        <button
                            aria-pressed={filter === "all"}
                            onClick={() => setFilter("all")}
                        >
                            All {rows.length} albums
                        </button>
                        {issues.size > 0 && (
                            <button
                                aria-pressed={filter === "issues"}
                                onClick={() => setFilter("issues")}
                            >
                                Review {issues.size}{" "}
                                {issues.size === 1 ? "issue" : "issues"}
                            </button>
                        )}
                        <button
                            aria-pressed={filter === "skipped"}
                            onClick={() => setFilter("skipped")}
                        >
                            Skipped ({skipped.length})
                        </button>
                    </div>
                    {filter === "issues" && (
                        <p>
                            Check missing or duplicate matches. Select a
                            replacement only if you want to change an existing
                            rating.
                        </p>
                    )}
                    {skipped.length > 0 ? (
                        <details className={css.export}>
                            <summary>Export skipped rows</summary>
                            <Summary counts={skipCounts(reasons)!} />
                            <small>
                                Save a copy now. Only counts are kept after you
                                import.
                            </small>
                            <Button
                                tone="secondary"
                                disabled={busy}
                                onClick={() => downloadSkipped(rows, skipped)}
                            >
                                Download skipped rows (JSON)
                            </Button>
                        </details>
                    ) : (
                        filter === "skipped" && (
                            <p role="status">
                                No skipped rows. All albums are selected.
                            </p>
                        )
                    )}
                    <ol className={css.rows}>
                        {rows.map(
                            ({ album: a, match: m, ambiguous, choice }, i) => {
                                if (
                                    filter === "skipped" &&
                                    selected.includes(i)
                                )
                                    return null;
                                if (
                                    filter === "issues" &&
                                    issues.size &&
                                    !issues.has(i)
                                )
                                    return null;
                                const action = m
                                    ? decision(a, m)
                                    : choice === "skipped"
                                      ? "Skipped by app"
                                      : ambiguous
                                        ? "Multiple matches"
                                        : "No match";
                                const duplicate = m && duplicates.has(m.id);
                                const disabled =
                                    !m ||
                                    m.archived ||
                                    action === "Already saved";
                                return (
                                    <li key={i}>
                                        <label>
                                            <input
                                                name="selected"
                                                value={i}
                                                type="checkbox"
                                                checked={selected.includes(i)}
                                                disabled={disabled || busy}
                                                onChange={(e) => {
                                                    const rest =
                                                        selected.filter(
                                                            (j) =>
                                                                rows[j]!.match
                                                                    ?.id !==
                                                                m?.id,
                                                        );
                                                    setSelected(
                                                        e.target.checked
                                                            ? [...rest, i]
                                                            : rest,
                                                    );
                                                }}
                                            />
                                            <span>
                                                <strong>{a.title}</strong>
                                                <small>
                                                    {[
                                                        a.artist,
                                                        a.year,
                                                        a.rating !== null
                                                            ? score(a.rating)
                                                            : a.heard
                                                              ? "Listened"
                                                              : "Want to listen",
                                                    ]
                                                        .filter(Boolean)
                                                        .join(" · ")}
                                                </small>
                                                {m && (
                                                    <small>
                                                        {choice === "suggested"
                                                            ? "App suggestion → "
                                                            : "→ "}
                                                        {m.title} · {m.artist}
                                                        {m.year
                                                            ? " · " + m.year
                                                            : ""}
                                                    </small>
                                                )}
                                            </span>
                                            <span className={css.state}>
                                                {duplicate
                                                    ? "Duplicate · "
                                                    : ""}
                                                {action === "Replace rating"
                                                    ? "Replace " +
                                                      score(m!.rating!) +
                                                      " → " +
                                                      score(a.rating!)
                                                    : action}
                                            </span>
                                        </label>
                                        <Button
                                            tone="quiet"
                                            aria-label={
                                                (m
                                                    ? "Change match for "
                                                    : "Find album ") + a.title
                                            }
                                            aria-haspopup="dialog"
                                            disabled={busy}
                                            onClick={() => setSearch(i)}
                                        >
                                            {m ? "Change" : "Find album"}
                                        </Button>
                                    </li>
                                );
                            },
                        )}
                    </ol>
                    {search !== null && (
                        <Search
                            row={rows[search]!}
                            close={() => setSearch(null)}
                            choose={(match) => {
                                const updated = rows.map((r, i) =>
                                    i === search
                                        ? { ...r, match, choice: undefined }
                                        : r,
                                );
                                setRows(updated);
                                const others = selected.filter(
                                    (i) => i !== search && rows[i]?.match?.id !== match.id,
                                );
                                if (
                                    reviewRows(updated).initial.includes(search)
                                )
                                    others.push(search);
                                setSelected(others);
                                setFilter("all");
                                setSearch(null);
                            }}
                        />
                    )}
                </>
            )}
        </section>
    );
}

const batchLink = (id: string) => "/settings?tab=imports&draft=" + id;

function Batch({ id, expanded = false }: { id: string; expanded?: boolean }) {
    const [data, setData] = useState<{ albums: Match[]; eligible: boolean }>();
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        const ctl = new AbortController();
        request<{ albums: Match[]; eligible: boolean }>(
            path + "/" + id + "/batch",
            "GET",
            undefined,
            ctl.signal,
        )
            .then((r) => {
                if (!ctl.signal.aborted) setData(r);
            })
            .catch(() => {
                if (!ctl.signal.aborted) setFailed(true);
            });
        return () => ctl.abort();
    }, [id]);
    if (failed)
        return (
            <p role="alert">
                This batch couldn’t be opened. Check the account and expiry
                date.
            </p>
        );
    if (!data) return <p role="status">Loading imported albums…</p>;
    return (
        <>
            <div className={ui.row}>
                {!expanded && (
                    <ActionLink tone="secondary" href={batchLink(id)}>
                        View this batch
                    </ActionLink>
                )}
                <ActionLink tone="quiet" href="/settings?tab=profile#pins">
                    Pin four favorites
                </ActionLink>
            </div>
            {data.eligible && (
                <>
                    <div className={ui.row}>
                        <QuickDuel batch={data.albums.map((a) => a.id)} />
                        <ActionLink tone="quiet" href="/rankings">
                            Start a round →
                        </ActionLink>
                    </div>
                    <p>Your ratings stay the same.</p>
                </>
            )}
            {expanded && (
                <ul aria-label="Imported albums">
                    {data.albums.map((album) => (
                        <li key={album.id}>
                            <Link
                                className={css.item}
                                href={"/albums/" + album.id}
                                prefetch={false}
                            >
                                <div>
                                    <strong>{album.title}</strong>
                                    <small>{album.artist}</small>
                                </div>
                                <span>
                                    {album.archived
                                        ? "Archived"
                                        : album.rating !== null
                                          ? score(album.rating)
                                          : album.wanted
                                            ? "Want to listen"
                                            : album.heard
                                              ? "Listened"
                                              : "Open album"}
                                </span>
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
        </>
    );
}

export function Imports({ draftId }: { draftId: string | null }) {
    const { ask, confirmation } = useConfirmation();
    const [discarding, setDiscarding] = useState(false);
    async function discard(id: string) {
        setDiscarding(true);
        try {
            await request(path + "/" + id, "DELETE");
            refresh((value) => value + 1);
        } catch {
            setNotice("Couldn’t discard this draft. Refresh and try again.");
        } finally {
            setDiscarding(false);
        }
    }
    const [inbox, setInbox] = useState<Inbox | null>(null);
    const [recent, setRecent] = useState("");
    const [loading, setLoading] = useState(true);
    const [notice, setNotice] = useState("");
    const [attempt, refresh] = useState(0);
    useEffect(() => {
        const ctl = new AbortController();
        request<Inbox>(path, "GET", undefined, ctl.signal)
            .then((data) => {
                if (!ctl.signal.aborted) setInbox(data);
            })
            .catch(() => {
                if (!ctl.signal.aborted)
                    setNotice("Couldn’t refresh drafts. Try again.");
            })
            .finally(() => {
                if (!ctl.signal.aborted) setLoading(false);
            });
        return () => ctl.abort();
    }, [attempt, draftId]);
    function open(id?: string) {
        setNotice("");
        setLoading(true);
        window.history.pushState(
            null,
            "",
            "/settings?tab=imports" + (id ? "&draft=" + id : ""),
        );
    }
    const draft = inbox?.drafts.find((d) => d.id === draftId);
    if (draft?.hasBatch)
        return (
            <section className={ui.section + " " + css.review}>
                <ActionLink tone="quiet" href="/settings?tab=imports">
                    ← All imports
                </ActionLink>
                <h2>{draft.source}</h2>
                <p>
                    {draft.imported} of {draft.count} imported · No diary
                    entries added. This batch link expires{" "}
                    {date(draft.expiresAt)}.
                </p>
                {draft.skipSummary && <Summary counts={draft.skipSummary} />}
                <Batch id={draft.id} key={draft.id} expanded />
            </section>
        );
    if (draft && draft.imported === null)
        return (
            <div className={css.review}>
                <Review
                    key={draft.id}
                    draft={draft}
                    back={() => open()}
                    finish={(count) => {
                        setInbox(null);
                        setRecent(draft.id);
                        open();
                        setNotice(
                            count +
                                " album" +
                                (count === 1 ? "" : "s") +
                                " imported. No diary entries added.",
                        );
                    }}
                />
            </div>
        );
    return (
        <div className={css.wrap}>
            <section className={ui.section}>
                <h2>Album imports</h2>
                {confirmation}
                <p>
                    Review lists and ratings before adding them to your library.
                    Drafts expire after seven days.
                </p>
                {notice && (
                    <p role="status" className={css.notice}>
                        {notice}
                    </p>
                )}
                {recent && !draftId && <Batch key={recent} id={recent} />}
                {!loading && draftId && !draft && (
                    <p>
                        This draft is no longer available. Check the account
                        you’re signed in with.
                    </p>
                )}
                <div className={ui.row}>
                    <Button
                        tone="secondary"
                        disabled={loading}
                        onClick={() => {
                            setNotice("");
                            setLoading(true);
                            refresh(attempt + 1);
                        }}
                    >
                        {loading ? "Loading…" : "Refresh drafts"}
                    </Button>
                    <ActionLink tone="quiet" href="/library">
                        View library →
                    </ActionLink>
                </div>
                {inbox && !inbox.drafts.length && (
                    <p className={css.empty}>
                        No drafts yet. Send your first list from a connected
                        app.
                    </p>
                )}
                {orderedDrafts(inbox?.drafts ?? []).map((item) => (
                    <div key={item.id} className={css.item}>
                        <div>
                            <strong>{item.source}</strong>
                            <small>
                                {item.imported === null
                                    ? item.count +
                                      (item.count === 1
                                          ? " album · Expires "
                                          : " albums · Expires ") +
                                      date(item.expiresAt)
                                    : item.imported +
                                      " of " +
                                      item.count +
                                      " imported"}
                            </small>
                            {item.imported !== null && (
                                <>
                                    {item.skipSummary &&
                                        item.count > item.imported && (
                                            <Summary
                                                counts={item.skipSummary}
                                            />
                                        )}
                                    <small>No diary entries were added.</small>
                                </>
                            )}
                        </div>
                        {item.hasBatch && (
                            <ActionLink tone="quiet" href={batchLink(item.id)}>
                                View batch
                            </ActionLink>
                        )}
                        {item.imported === null && (
                            <>
                                <Button
                                    tone="secondary"
                                    onClick={() => open(item.id)}
                                >
                                    Review
                                </Button>
                                <Button
                                    tone="quiet"
                                    disabled={discarding}
                                    onClick={() =>
                                        ask({
                                            title: "Discard this draft?",
                                            message:
                                                "Discard “" +
                                                item.source +
                                                "”? Your library will stay unchanged.",
                                            cancel: "Keep draft",
                                            confirm: "Discard draft",
                                            onConfirm: () =>
                                                void discard(item.id),
                                        })
                                    }
                                >
                                    Discard
                                </Button>
                            </>
                        )}
                    </div>
                ))}
            </section>
            <Instructions />
        </div>
    );
}

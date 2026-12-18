"use client";
import { trackAction } from "../../lib/umami";
import { useEffect, useState } from "react";
import Link from "next/link";
import { QuickDuel } from "../rankings/duel";
import { request } from "../albums/[mbid]/album-client";
import { Modal } from "../albums/[mbid]/album-primitives";
import {
    decision,
    skipLabels,
    skippedRows,
    skipCounts,
    type Match,
    type PreviewRow,
    type Selection,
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
                Connect an MCP app to send album lists and ratings here for
                review.
            </p>
            <Link href="/settings?tab=apps" className={ui.text}>
                Manage connected apps →
            </Link>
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
                    autoFocus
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
const duplicates = (rows: PreviewRow[], id: string) =>
    rows.filter((r) => r.match?.id === id).length > 1;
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
    const [attempt, retry] = useState(0);
    const [filter, setFilter] = useState<"all" | "issues" | "skipped">("all");
    const issues = new Set(
        rows.flatMap(({ album, match }, i) =>
            !match ||
            duplicates(rows, match.id) ||
            decision(album, match) === "Replace rating"
                ? [i]
                : [],
        ),
    );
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
                setSelected(
                    data.flatMap(({ album, match }, i) =>
                        match &&
                        !duplicates(data, match.id) &&
                        [
                            "Add rating",
                            "Mark as listened",
                            "Want to listen",
                        ].includes(decision(album, match))
                            ? [i]
                            : [],
                    ),
                );
            })
            .catch(() => {
                if (!ctl.signal.aborted) setError("Couldn’t load this draft.");
            });
        return () => ctl.abort();
    }, [draft.id, attempt]);
    const picks = selected.map((index): Selection => {
        const row = rows[index]!,
            m = row.match!;
        return {
            index,
            id: m.id,
            previous: m.rating,
            replace: decision(row.album, m) === "Replace rating",
        };
    });
    const replacements = picks.filter((p) => p.replace).length;
    const skipped = skippedRows(rows, selected);
    const reasons = skipped.map((row) => row.reason);
    async function apply() {
        if (
            replacements &&
            !window.confirm(
                "Replace " +
                    replacements +
                    (replacements === 1
                        ? " existing rating?"
                        : " existing ratings?"),
            )
        )
            return;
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
            <button onClick={back} className={ui.text} disabled={busy}>
                ← All imports
            </button>
            <h2>{draft.source}</h2>
            <p>
                Rated albums count as listened and follow your profile
                visibility. No diary entries or feed posts are created. Select a
                replacement only if you want to change an existing rating.
            </p>
            {error ? (
                <div role="alert">
                    {error}{" "}
                    <button
                        className={ui.pill}
                        onClick={() => {
                            setRows([]);
                            setFilter("all");
                            setSelected([]);
                            setError("");
                            retry(attempt + 1);
                        }}
                    >
                        Reload matches
                    </button>
                </div>
            ) : !rows.length ? (
                <p role="status">Matching albums…</p>
            ) : (
                <>
                    <div className={css.actions}>
                        <div>
                            <strong>
                                {selected.length} of {rows.length} selected
                            </strong>
                            <small>
                                {replacements
                                    ? replacements +
                                      (replacements === 1
                                          ? " rating change · "
                                          : " rating changes · ")
                                    : ""}
                                {rows.length - selected.length} skipped
                            </small>
                        </div>
                        <button
                            disabled={busy || !selected.length}
                            className={ui.primary}
                            onClick={apply}
                        >
                            {busy
                                ? "Importing…"
                                : "Import " +
                                  selected.length +
                                  (selected.length === 1
                                      ? " album"
                                      : " albums")}
                        </button>
                    </div>
                    <div aria-live="polite">
                        {(skipped.length > 0 || filter === "skipped") && (
                            <>
                                <Summary counts={skipCounts(reasons)!} />
                                <button
                                    className={ui.text}
                                    aria-pressed={filter === "skipped"}
                                    onClick={() =>
                                        setFilter(
                                            filter === "skipped"
                                                ? "all"
                                                : "skipped",
                                        )
                                    }
                                >
                                    {filter === "skipped"
                                        ? "Show all albums"
                                        : "Review skipped rows"}
                                </button>
                                {" · "}
                                <button
                                    className={ui.text}
                                    disabled={busy || !skipped.length}
                                    onClick={() =>
                                        downloadSkipped(rows, skipped)
                                    }
                                >
                                    Download skipped rows (JSON)
                                </button>
                                <small>
                                    Save a copy now. Only counts are kept after
                                    you import.
                                </small>
                            </>
                        )}
                    </div>
                    {issues.size > 0 && issues.size < rows.length && (
                        <button
                            className={ui.text}
                            aria-pressed={filter === "issues"}
                            onClick={() =>
                                setFilter(
                                    filter === "issues" ? "all" : "issues",
                                )
                            }
                        >
                            {filter === "issues"
                                ? "Show all albums"
                                : "Show only conflicts and missing matches (" +
                                  issues.size +
                                  ")"}
                        </button>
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
                                const duplicate = m && duplicates(rows, m.id);
                                const disabled =
                                    !m ||
                                    m.archived ||
                                    action === "Already saved";
                                return (
                                    <li key={i}>
                                        <label>
                                            <input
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
                                        <button
                                            className={ui.text}
                                            disabled={busy}
                                            onClick={() => setSearch(i)}
                                        >
                                            {m ? "Change" : "Find album"}
                                        </button>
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
                                    (i) => i !== search,
                                );
                                const change = decision(
                                    updated[search]!.album,
                                    match,
                                );
                                if (
                                    !duplicates(updated, match.id) &&
                                    change !== "Replace rating" &&
                                    change !== "Archived" &&
                                    change !== "Already saved"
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
                    <Link className={ui.pill} href={batchLink(id)}>
                        View this batch
                    </Link>
                )}
                <Link className={ui.text} href="/settings?tab=profile#pins">
                    Pin four favorites
                </Link>
            </div>
            {data.eligible && (
                <>
                    <div className={ui.row}>
                        <QuickDuel batch={data.albums.map((a) => a.id)} />
                        <Link className={ui.text} href="/rankings">
                            Start a round →
                        </Link>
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
                <Link className={ui.text} href="/settings?tab=imports">
                    ← All imports
                </Link>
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
                    <button
                        className={ui.pill}
                        disabled={loading}
                        onClick={() => {
                            setNotice("");
                            setLoading(true);
                            refresh(attempt + 1);
                        }}
                    >
                        {loading ? "Loading…" : "Refresh drafts"}
                    </button>
                    <Link className={ui.text} href="/library">
                        View library →
                    </Link>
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
                            <Link className={ui.text} href={batchLink(item.id)}>
                                View batch
                            </Link>
                        )}
                        {item.imported === null && (
                            <>
                                <button
                                    className={ui.pill}
                                    onClick={() => open(item.id)}
                                >
                                    Review
                                </button>
                                <button
                                    className={ui.text}
                                    onClick={async () => {
                                        if (
                                            !window.confirm(
                                                "Discard this draft? Your library will stay unchanged.",
                                            )
                                        )
                                            return;
                                        try {
                                            await request(
                                                path + "/" + item.id,
                                                "DELETE",
                                            );
                                            refresh(attempt + 1);
                                        } catch {
                                            setNotice(
                                                "Couldn’t discard this draft. Refresh and try again.",
                                            );
                                        }
                                    }}
                                >
                                    Discard
                                </button>
                            </>
                        )}
                    </div>
                ))}
            </section>
            <Instructions />
        </div>
    );
}

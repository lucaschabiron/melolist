"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { request } from "../release-groups/[mbid]/album-client";
import { Modal } from "../release-groups/[mbid]/album-primitives";
import {
    decision,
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
};
type Assistant = "ChatGPT" | "Codex";
type Inbox = {
    connected: boolean;
    codexConnected: boolean;
    resource: string;
    drafts: Draft[];
};
function Copy({ label, value }: { label: string; value: string }) {
    const [state, set] = useState("Copy");
    return (
        <div className={css.copy}>
            <label>
                {label}
                <input
                    readOnly
                    value={value}
                    onFocus={(e) => e.target.select()}
                />
            </label>
            <button
                className={ui.pill}
                onClick={async () => {
                    try {
                        await navigator.clipboard.writeText(value);
                        set("Copied");
                    } catch {
                        set("Select text");
                    }
                }}
            >
                {state}
            </button>
        </div>
    );
}

function Connect({
    inbox,
    disconnect,
}: {
    inbox: Inbox;
    disconnect: (client: Assistant) => void;
}) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    async function revoke(client: Assistant) {
        setBusy(true);
        setError(false);
        try {
            await request(path + "/connection?client=" + client, "DELETE");
            disconnect(client);
        } catch {
            setError(true);
        } finally {
            setBusy(false);
        }
    }
    const active: Assistant[] = [];
    if (inbox.connected) active.push("ChatGPT");
    if (inbox.codexConnected) active.push("Codex");
    return (
        <section className={ui.section}>
            <h2>
                Connected <em className="editorial">apps</em>
            </h2>
            {active.length > 0 && (
                <>
                    <p>
                        These apps can prepare album imports and check their
                        status. Disconnecting an app ends its access on all
                        devices. Existing drafts stay available.
                    </p>
                    <div className={ui.row}>
                        {active.map((client) => (
                            <button
                                key={client}
                                className={ui.red}
                                disabled={busy}
                                onClick={() => revoke(client)}
                            >
                                Disconnect {client}
                            </button>
                        ))}
                    </div>
                    {error && (
                        <p role="alert">
                            Couldn’t disconnect. Refresh and try again.
                        </p>
                    )}
                </>
            )}
            {active.length < 2 && (
                <>
                    {!inbox.connected && (
                        <p>
                            In ChatGPT on the web, open Plugins and choose{" "}
                            <strong>Add custom MCP server</strong>.
                        </p>
                    )}
                    {!inbox.codexConnected && (
                        <p>
                            In Codex, add a Streamable HTTP server in MCP
                            settings. Use OAuth and choose CIMD if prompted.
                        </p>
                    )}
                    <Copy label="Server URL" value={inbox.resource} />
                    <p>
                        Sign in to MeloList and approve access to import drafts.
                        Only you can save albums to your library.
                    </p>
                </>
            )}
            <details>
                <summary>How to import an album list</summary>
                <ol>
                    <li>
                        Give your assistant a list or export with album titles,
                        artists and optional ratings. Include the rating scale.
                    </li>
                    <li>
                        Ask it to prepare a MeloList import. Follow the link it
                        returns or refresh your drafts here.
                    </li>
                    <li>
                        Review the matches, then import the albums you select.
                    </li>
                </ol>
                <p>Example prompt</p>
                <blockquote>
                    Import this CSV into MeloList. My ratings are out of five.
                    Put unrated albums in Want to listen.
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
    const [issuesOnly, setIssuesOnly] = useState(false);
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
                            "Mark listened",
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
    async function apply() {
        setBusy(true);
        try {
            const result = await request<{ imported: number }>(
                path + "/" + draft.id + "/apply",
                "POST",
                { picks },
            );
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
                visibility. Nothing is posted to the feed. Select a replacement
                only if you want to change an existing rating.
            </p>
            {error ? (
                <div role="alert">
                    {error}{" "}
                    <button
                        className={ui.pill}
                        onClick={() => {
                            setRows([]);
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
                            {busy ? "Importing…" : "Import selected"}
                        </button>
                    </div>
                    <p>
                        Skipped rows will be discarded when you import. Your
                        favorites, reviews and listening dates stay as they are.
                    </p>
                    {issues.size > 0 && issues.size < rows.length && (
                        <button
                            className={ui.text}
                            aria-pressed={issuesOnly}
                            onClick={() => setIssuesOnly(!issuesOnly)}
                        >
                            {issuesOnly
                                ? "Show all albums"
                                : "Show only conflicts and missing matches (" +
                                  issues.size +
                                  ")"}
                        </button>
                    )}
                    <ol className={css.rows}>
                        {rows.map(({ album: a, match: m, ambiguous }, i) => {
                            if (issuesOnly && issues.size && !issues.has(i))
                                return null;
                            const action = m
                                ? decision(a, m)
                                : ambiguous
                                  ? "Multiple matches"
                                  : "No match";
                            const duplicate = m && duplicates(rows, m.id);
                            const disabled =
                                !m || m.archived || action === "Already saved";
                            return (
                                <li key={i}>
                                    <label>
                                        <input
                                            type="checkbox"
                                            checked={selected.includes(i)}
                                            disabled={disabled || busy}
                                            onChange={(e) => {
                                                const rest = selected.filter(
                                                    (j) =>
                                                        rows[j]!.match?.id !==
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
                                                    → {m.title} · {m.artist}
                                                    {m.year
                                                        ? " · " + m.year
                                                        : ""}
                                                </small>
                                            )}
                                        </span>
                                        <span className={css.state}>
                                            {duplicate ? "Duplicate · " : ""}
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
                        })}
                    </ol>
                    {search !== null && (
                        <Search
                            row={rows[search]!}
                            close={() => setSearch(null)}
                            choose={(match) => {
                                const updated = rows.map((r, i) =>
                                    i === search ? { ...r, match } : r,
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
                                setIssuesOnly(false);
                                setSearch(null);
                            }}
                        />
                    )}
                </>
            )}
        </section>
    );
}

export function Imports({ draftId }: { draftId: string | null }) {
    const [inbox, setInbox] = useState<Inbox | null>(null);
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
    const draft = inbox?.drafts.find(
        (d) => d.id === draftId && d.imported === null,
    );
    if (draftId && draft)
        return (
            <div className={css.review}>
                <Review
                    key={draft.id}
                    draft={draft}
                    back={() => open()}
                    finish={(count) => {
                        setInbox(null);
                        open();
                        setNotice(
                            count +
                                " album" +
                                (count === 1 ? "" : "s") +
                                " imported.",
                        );
                    }}
                />
            </div>
        );
    return (
        <div className={css.wrap}>
            <section className={ui.section}>
                <h2>
                    Album <em className="editorial">imports</em>
                </h2>
                <p>
                    Review lists and ratings before adding them to your library.
                    Drafts expire after seven days.
                </p>
                {notice && (
                    <p role="status" className={css.notice}>
                        {notice}
                    </p>
                )}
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
                        No drafts yet. Send your first list from Codex or
                        ChatGPT.
                    </p>
                )}
                {inbox?.drafts.map((item) => (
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
                        </div>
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
            {inbox && (
                <Connect
                    inbox={inbox}
                    disconnect={(client) =>
                        setInbox({
                            ...inbox,
                            [client === "Codex"
                                ? "codexConnected"
                                : "connected"]: false,
                        })
                    }
                />
            )}
        </div>
    );
}

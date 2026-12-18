"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { request } from "../albums/[mbid]/album-client";
import { Modal } from "../albums/[mbid]/album-primitives";
import ui from "./settings.module.css";
import css from "./imports.module.css";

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

type Connection = {
    id: string;
    client: string;
    publisher: string | null;
    destination: string;
    local: boolean;
    connectedAt: string | null;
    expiresAt: string;
};
type Access = { connections: Connection[]; resource: string };
const endpoint = "users/me/imports/connections";
function address(app: Connection) {
    return [
        app.publisher !== app.destination && app.publisher,
        app.local ? "Local app (" + app.destination + ")" : app.destination,
    ]
        .filter(Boolean)
        .join(" → ");
}
const date = (value: string) =>
    new Date(value).toLocaleString("en", {
        dateStyle: "medium",
        timeStyle: "short",
    });

export function Apps() {
    const [access, setAccess] = useState<Access | null>(null);
    const [target, setTarget] = useState<Connection | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    const [notice, setNotice] = useState("");
    const [attempt, reload] = useState(0);
    useEffect(() => {
        const ctl = new AbortController();
        const refresh = () =>
            request<Access>(endpoint, "GET", undefined, ctl.signal)
                .then((result) => {
                    if (!ctl.signal.aborted) {
                        setAccess(result);
                        setError(false);
                    }
                })
                .catch(() => {
                    if (!ctl.signal.aborted) setError(true);
                });
        void refresh();
        window.addEventListener("focus", refresh);
        return () => {
            ctl.abort();
            window.removeEventListener("focus", refresh);
        };
    }, [attempt]);
    async function disconnect() {
        if (!target || busy) return;
        setBusy(true);
        try {
            await request(endpoint + "/" + target.id, "DELETE");
            setAccess(
                (prev) =>
                    prev && {
                        ...prev,
                        connections: prev.connections.filter(
                            (c) => c.id !== target.id,
                        ),
                    },
            );
            setNotice(target.client + " disconnected.");
            setTarget(null);
            reload((n) => n + 1);
        } catch {
            setError(true);
        } finally {
            setBusy(false);
        }
    }
    function close() {
        if (!busy) {
            setTarget(null);
            setError(false);
        }
    }
    return (
        <div className={css.wrap}>
            <section className={ui.section}>
                <h2>Connected apps</h2>
                <p>
                    Only you can approve imports and save albums to your
                    library.
                </p>
                {notice && (
                    <p role="status" className={css.notice}>
                        {notice}
                    </p>
                )}
                {error && !target ? (
                    <div role="alert">
                        Couldn’t load your connections.
                        <button
                            className={ui.text}
                            onClick={() => reload((n) => n + 1)}
                        >
                            Try again
                        </button>
                    </div>
                ) : !access ? (
                    <p role="status">Loading connections…</p>
                ) : access.connections.length === 0 ? (
                    <p className={css.empty}>No apps connected yet.</p>
                ) : (
                    access.connections.map((app) => (
                        <div
                            key={app.id}
                            className={css.item + " " + css.connection}
                        >
                            <div>
                                <strong>
                                    <bdi>{app.client}</bdi>
                                </strong>
                                <small dir="ltr">{address(app)}</small>
                                <small>
                                    {app.connectedAt
                                        ? "Connected " + date(app.connectedAt)
                                        : "Access expires " +
                                          date(app.expiresAt)}
                                </small>
                                <p id={"access-" + app.id}>
                                    Can prepare import drafts, suggest album
                                    matches and check import status.
                                </p>
                            </div>
                            <button
                                className={ui.pill}
                                aria-label={"Disconnect " + app.client}
                                aria-describedby={"access-" + app.id}
                                onClick={() => {
                                    setNotice("");
                                    setTarget(app);
                                }}
                            >
                                Disconnect
                            </button>
                        </div>
                    ))
                )}
                <Link className={ui.text} href="/settings?tab=imports">
                    Review imports →
                </Link>
            </section>
            <section className={ui.section}>
                <h2>Connect an app</h2>
                <p>
                    Add this address as a remote MCP server in your app. Choose
                    OAuth, then sign in to MeloList and approve access.
                </p>
                {access && <Copy label="Server URL" value={access.resource} />}
                <details>
                    <summary>Which apps can I use?</summary>
                    <p>
                        Use an app that supports MCP over Streamable HTTP and
                        OAuth, such as Claude, ChatGPT or Codex. Choose
                        automatic client registration or client metadata if
                        asked. Leave the client ID and secret blank.
                    </p>
                </details>
            </section>
            {target && (
                <Modal label="Disconnect app" close={close} busy={busy}>
                    <div className={css.search}>
                        <h2>
                            Disconnect <bdi>{target.client}</bdi>?
                        </h2>
                        <small dir="ltr">{address(target)}</small>
                        <p>
                            This connection will lose access immediately. Your
                            drafts and other connections will stay available.
                        </p>
                        {error && (
                            <p role="alert">
                                Couldn’t disconnect. Close this window and
                                refresh your apps.
                            </p>
                        )}
                        <div className={ui.row}>
                            <button
                                className={ui.pill}
                                disabled={busy}
                                onClick={close}
                            >
                                Cancel
                            </button>
                            <button
                                className={ui.red}
                                disabled={busy}
                                onClick={disconnect}
                            >
                                Disconnect
                            </button>
                        </div>
                    </div>
                </Modal>
            )}
        </div>
    );
}

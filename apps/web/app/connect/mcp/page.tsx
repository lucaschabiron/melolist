"use client";
import { Access } from "../../_ui/access";
import { Button, ActionLink } from "../../_ui/controls";
import { useEffect, useState } from "react";
import { request } from "../../(app)/albums/[mbid]/album-client";
import css from "./consent.module.css";

type Preview = {
    account: string;
    handle: string;
    ready: true;
    client: string;
    local: boolean;
    publisher: string | null;
    destination: string;
    query: string;
};
const endpoint = "users/me/imports/consent";
export default function Consent() {
    const [preview, setPreview] = useState<Preview | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    useEffect(() => {
        const ctl = new AbortController();
        const query = window.location.search;
        request<Preview>(
            endpoint,
            "POST",
            { query, action: "preview" },
            ctl.signal,
        )
            .then((data) => {
                if (!ctl.signal.aborted) setPreview({ ...data, query });
            })
            .catch(() => {
                if (!ctl.signal.aborted) setError(true);
            });
        return () => ctl.abort();
    }, []);
    async function decide(action: "allow" | "deny") {
        if (!preview || busy) return;
        setBusy(true);
        try {
            const result = await request<{ redirect: string }>(
                endpoint,
                "POST",
                {
                    query: preview.query,
                    action,
                    account: preview.account,
                },
            );
            window.location.replace(result.redirect);
        } catch {
            setError(true);
            setBusy(false);
        }
    }
    return (
        <Access
            title={
                preview && !error ? (
                    <>
                        Connect{" "}
                        <em className="editorial">
                            <bdi>{preview.client}</bdi>
                        </em>
                    </>
                ) : (
                    "Connect to MeloList"
                )
            }
            description={
                error ? (
                    "Connection unavailable"
                ) : preview ? (
                    <>
                        Signed in as{" "}
                        <strong>
                            <bdi>@{preview.handle}</bdi>
                        </strong>
                    </>
                ) : (
                    "Checking the connection…"
                )
            }
        >
            <div className={css.content}>
                {error ? (
                    <>
                        <p role="alert">
                            We couldn’t verify this connection. Start a new
                            connection from your app and check that you’re
                            signed in to the right account.
                        </p>
                        <ActionLink href="/settings?tab=apps">
                            Back to connected apps →
                        </ActionLink>
                    </>
                ) : (
                    preview && (
                        <>
                            <section>
                                <h2>What this app can do</h2>
                                <ul>
                                    <li>
                                        Prepare drafts from album lists and
                                        ratings you share with it.
                                    </li>
                                    <li>
                                        Find albums, suggest matches in its own
                                        drafts and check import status.
                                    </li>
                                </ul>
                            </section>
                            <p>
                                This app can’t read your library or save
                                changes. You review every import in MeloList.
                            </p>
                            <p>
                                {preview.publisher ? (
                                    <>
                                        App details from{" "}
                                        <strong>{preview.publisher}</strong>.
                                    </>
                                ) : (
                                    "The app provided its own name."
                                )}{" "}
                                {preview.local
                                    ? "Continue only if you started this on this device."
                                    : "Check the return address before allowing access."}
                                <br />
                                Return to{" "}
                                <strong dir="ltr">{preview.destination}</strong>
                            </p>
                            <div className="ui-actions">
                                <Button
                                    tone="secondary"
                                    disabled={busy}
                                    onClick={() => decide("deny")}
                                >
                                    Cancel
                                </Button>
                                <Button
                                    disabled={busy}
                                    onClick={() => decide("allow")}
                                >
                                    Allow access
                                </Button>
                            </div>
                        </>
                    )
                )}
            </div>
        </Access>
    );
}

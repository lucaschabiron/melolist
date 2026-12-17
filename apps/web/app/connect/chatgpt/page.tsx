"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { BrandLogo } from "../../brand-logo";
import { request } from "../../(app)/release-groups/[mbid]/album-client";
import css from "./consent.module.css";

type Preview = { account: string; handle: string; ready: true };
const endpoint = "users/me/imports/consent";
export default function Consent() {
    const [preview, setPreview] = useState<Preview | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    useEffect(() => {
        const ctl = new AbortController();
        request<Preview>(
            endpoint,
            "POST",
            { query: window.location.search, action: "preview" },
            ctl.signal,
        )
            .then((data) => {
                if (!ctl.signal.aborted) setPreview(data);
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
                    query: window.location.search,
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
        <main className={css.page}>
            <div className={css.content}>
                <BrandLogo width={137} />
                <h1>
                    Connect <em className="editorial">ChatGPT</em>
                </h1>
                {error ? (
                    <>
                        <p role="alert">
                            We couldn’t verify this connection. Start again from
                            ChatGPT and make sure you’re signed in to the right
                            account.
                        </p>
                        <Link href="/settings?tab=imports">
                            Back to imports →
                        </Link>
                    </>
                ) : !preview ? (
                    <p role="status">Checking the connection…</p>
                ) : (
                    <>
                        <p>
                            Signed in as <strong>@{preview.handle}</strong>
                        </p>
                        <section>
                            <h2>Allow ChatGPT to</h2>
                            <ul>
                                <li>
                                    Prepare drafts from album lists and ratings
                                    you share with it.
                                </li>
                                <li>
                                    Check the status and counts of an import.
                                </li>
                            </ul>
                        </section>
                        <p>
                            ChatGPT can’t read your library or save changes. You
                            review every import in MeloList.
                        </p>
                        <p>
                            Only continue if you started this connection in
                            ChatGPT. You can disconnect at any time in Settings
                            → Imports.
                        </p>
                        <div className={css.actions}>
                            <button
                                disabled={busy}
                                onClick={() => decide("deny")}
                            >
                                Cancel
                            </button>
                            <button
                                disabled={busy}
                                onClick={() => decide("allow")}
                            >
                                Allow access
                            </button>
                        </div>
                    </>
                )}
            </div>
        </main>
    );
}

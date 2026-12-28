"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AccountForm } from "../../_ui/account-form";
import { Button, PageTitle } from "../../_ui/controls";
import { Main } from "../../_ui/page";
import css from "./admin.module.css";

async function changeAccess(action: { code: string } | { lock: true }) {
    const response = await fetch("/admin/access", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(action),
        redirect: "error",
        signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    return response?.status;
}

export function Unlock() {
    const [error, setError] = useState("");
    const [pending, setPending] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    return (
        <Main className="ui-frame">
            <section className={css.unlock}>
                <h1 className="index-title">Unlock analytics</h1>
                <p>
                    Enter the six-digit code from your authenticator app. Access
                    lasts 15 minutes on this device.
                </p>
                <AccountForm
                    onSubmit={async (event) => {
                        event.preventDefault();
                        if (pending || !input.current) return;
                        const code = input.current.value;
                        input.current.value = "";
                        setError("");
                        setPending(true);
                        const status = await changeAccess({ code });
                        if (status === 204) return window.location.reload();
                        setPending(false);
                        setError(
                            status === 429
                                ? "Too many attempts. Try again in 10 minutes."
                                : status === 403
                                  ? "Code invalid or already used. Try a new code."
                                  : "Unable to unlock. Refresh the page and try again.",
                        );
                        input.current?.focus();
                    }}
                >
                    <label htmlFor="admin-code">Authenticator code</label>
                    <input
                        id="admin-code"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]{6}"
                        autoComplete="one-time-code"
                        maxLength={6}
                        required
                        ref={input}
                        readOnly={pending}
                        aria-describedby={error ? "code-error" : undefined}
                    />
                    {error && (
                        <p role="alert" id="code-error">
                            {error}
                        </p>
                    )}
                    <Button disabled={pending} type="submit">
                        {pending ? "Checking…" : "Unlock"}
                    </Button>
                </AccountForm>
            </section>
        </Main>
    );
}

export function AdminSession({
    lifetime,
    filters,
    children,
}: {
    lifetime: number;
    filters: ReactNode;
    children: ReactNode;
}) {
    const report = useRef<HTMLDivElement>(null);
    const [failed, setFailed] = useState(false);
    const [pending, setPending] = useState(false);
    useEffect(() => {
        const hide = () => {
            if (report.current) report.current.hidden = true;
        };
        const reload = () => {
            hide();
            window.location.reload();
        };
        const restored = (event: PageTransitionEvent) => {
            if (event.persisted) reload();
        };
        const deadline = Date.now() + lifetime;
        const onVisible = () => {
            if (!document.hidden && Date.now() >= deadline) reload();
        };
        const timer = window.setTimeout(reload, lifetime);
        const channel =
            typeof BroadcastChannel !== "undefined"
                ? new BroadcastChannel("admin-lock")
                : null;
        if (channel) channel.onmessage = reload;
        window.addEventListener("pagehide", hide);
        window.addEventListener("pageshow", restored);
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            window.clearTimeout(timer);
            channel?.close();
            window.removeEventListener("pagehide", hide);
            window.removeEventListener("pageshow", restored);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [lifetime]);

    async function lock() {
        setPending(true);
        if ((await changeAccess({ lock: true })) !== 204) {
            setFailed(true);
            setPending(false);
            return;
        }
        if (typeof BroadcastChannel !== "undefined") {
            const channel = new BroadcastChannel("admin-lock");
            channel.postMessage("locked");
            channel.close();
        }
        window.location.reload();
    }
    return (
        <div ref={report}>
            <PageTitle
                actions={
                    <>
                        {filters}
                        {failed && (
                            <p role="alert">Lock failed. Retry or sign out.</p>
                        )}
                        <Button tone="quiet" onClick={lock} disabled={pending}>
                            Lock admin
                        </Button>
                    </>
                }
            >
                Analytics
            </PageTitle>
            {children}
        </div>
    );
}

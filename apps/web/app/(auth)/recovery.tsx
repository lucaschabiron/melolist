"use client";
import { AccountForm } from "../_ui/account-form";
import { Access, AccountField } from "../_ui/access";
import { Button, ActionLink } from "../_ui/controls";
import { focusInvalid } from "../_ui/field";
import Link from "next/link";
import { useState } from "react";
import { authClient } from "../lib/auth-client";

export default function Recovery({ reset = false }: { reset?: boolean }) {
    const [busy, setBusy] = useState(false),
        [done, setDone] = useState(false),
        [invalid, setInvalid] = useState(false),
        [error, setError] = useState("");
    const [fields, setFields] = useState<{
        email?: string;
        password?: string;
        confirmation?: string;
    }>({});
    async function submit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        if (busy) return;
        const data = new FormData(e.currentTarget);
        const newPassword = String(data.get("password") ?? "");
        const issues: typeof fields = {};
        if (reset) {
            if (newPassword.length < 8 || newPassword.length > 128)
                issues.password = "Use 8–128 characters.";
            if (
                !data.get("confirmation") ||
                newPassword !== data.get("confirmation")
            )
                issues.confirmation = "Enter the same password again.";
        } else if (
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
                String(data.get("email") ?? "").trim(),
            )
        )
            issues.email = "Enter a valid email address.";
        setFields(issues);
        if (Object.keys(issues).length) {
            focusInvalid(e.currentTarget);
            return;
        }
        setBusy(true);
        setError("");
        try {
            const token = new URLSearchParams(location.hash.slice(1)).get(
                "token",
            );
            if (reset && !token) {
                setInvalid(true);
                return;
            }
            const result = reset
                ? await authClient.resetPassword({ token: token!, newPassword })
                : await authClient.requestPasswordReset({
                      email: String(data.get("email")).trim().toLowerCase(),
                  });
            if (result.error) {
                if (reset && result.error.code === "INVALID_TOKEN")
                    setInvalid(true);
                else
                    setError(
                        result.error.status === 429
                            ? "Too many attempts. Please wait a minute and try again."
                            : "Couldn’t complete your request. Please try again.",
                    );
                return;
            }
            if (reset) window.history.replaceState(null, "", location.pathname);
            setDone(true);
        } catch {
            setError("Couldn’t connect. Check your connection and try again.");
        } finally {
            setBusy(false);
        }
    }
    return (
        <Access
            title={
                invalid
                    ? "Link unavailable"
                    : done
                      ? reset
                          ? "Password updated"
                          : "Check your inbox"
                      : reset
                        ? "Choose a new password"
                        : "Forgot your password?"
            }
            description={
                invalid
                    ? "This link has expired or has already been used. Request a new link to continue."
                    : done
                      ? reset
                          ? "You’re signed out on all devices. Sign in with your new password."
                          : "If an account matches that email, you’ll receive a reset link. Check your spam folder too. The link expires in 30 minutes."
                      : reset
                        ? "Use 8–128 characters. Changing your password signs you out on all devices."
                        : "Enter your account email and we’ll send you a link to reset your password."
            }
        >
            {!invalid && !done && (
                <AccountForm onSubmit={submit} noValidate>
                    {reset ? (
                        <>
                            <AccountField
                                label="New password"
                                name="password"
                                type="password"
                                autoComplete="new-password"
                                minLength={8}
                                maxLength={128}
                                error={fields.password}
                                onChange={() =>
                                    setFields((v) => ({
                                        ...v,
                                        password: undefined,
                                    }))
                                }
                            />
                            <AccountField
                                label="Confirm password"
                                name="confirmation"
                                type="password"
                                autoComplete="new-password"
                                minLength={8}
                                maxLength={128}
                                error={fields.confirmation}
                                onChange={() =>
                                    setFields((v) => ({
                                        ...v,
                                        confirmation: undefined,
                                    }))
                                }
                            />
                        </>
                    ) : (
                        <AccountField
                            label="Email"
                            name="email"
                            type="email"
                            autoComplete="email"
                            error={fields.email}
                            onChange={() => setFields({})}
                        />
                    )}
                    {error && (
                        <p role="alert" className="text-danger">
                            {error}
                        </p>
                    )}
                    <Button type="submit" disabled={busy}>
                        {busy
                            ? "Please wait…"
                            : reset
                              ? "Reset password"
                              : "Send reset link"}
                    </Button>
                </AccountForm>
            )}
            {invalid && (
                <ActionLink tone="primary" href="/forgot-password">
                    Request a new link
                </ActionLink>
            )}
            {done && !reset && (
                <Button tone="secondary" onClick={() => setDone(false)}>
                    Try another email
                </Button>
            )}
            <div className="mt-4">
                <Link href="/login">Back to sign in</Link>
            </div>
        </Access>
    );
}

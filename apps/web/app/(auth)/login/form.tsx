"use client";
import { trackAction } from "../../lib/analytics";
import { AccountForm } from "../../_ui/account-form";
import { ReturnHint } from "../return-hint";
import { authReturn } from "../return-path";
import { useSearchParams } from "next/navigation";

import { Access, AccountField } from "../../_ui/access";
import { Button } from "../../_ui/controls";
import { focusInvalid } from "../../_ui/field";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient, signIn } from "../../lib/auth-client";

type FieldErrors = { identifier?: string; password?: string; form?: string };

export default function LoginPage() {
    const router = useRouter();
    const [identifier, setIdentifier] = useState("");
    const [password, setPassword] = useState("");
    const [errors, setErrors] = useState<FieldErrors>({});
    const [loading, setLoading] = useState(false);
    const [needsVerification, setNeedsVerification] = useState(false);
    const [resending, setResending] = useState(false);
    const [resendMessage, setResendMessage] = useState<string | null>(null);

    const trimmedIdentifier = identifier.trim();
    const isEmail = trimmedIdentifier.includes("@");
    const verificationEmail = isEmail ? trimmedIdentifier : null;

    const params = useSearchParams();
    const expired = params.get("verification") === "expired";
    const { destination, signup } = authReturn(params);
    const callbackURL =
        typeof window === "undefined"
            ? undefined
            : new URL(destination, window.location.origin).toString();

    const validate = (): FieldErrors => {
        const e: FieldErrors = {};
        if (trimmedIdentifier.length === 0) {
            e.identifier = "Enter your email or username.";
        } else if (
            trimmedIdentifier.includes("@") &&
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedIdentifier)
        ) {
            e.identifier = "Enter a valid email address.";
        } else if (
            !trimmedIdentifier.includes("@") &&
            trimmedIdentifier.length < 3
        ) {
            e.identifier = "Username must be at least 3 characters.";
        }
        if (!password) e.password = "Enter your password.";
        return e;
    };

    const handleSubmit = async (ev: React.FormEvent<HTMLFormElement>) => {
        ev.preventDefault();
        if (loading) return;
        const form = ev.currentTarget;
        const v = validate();
        if (Object.keys(v).length) {
            setErrors(v);
            focusInvalid(form);
            return;
        }
        setLoading(true);
        setErrors({});
        try {
            setNeedsVerification(false);
            setResendMessage(null);
            const { error } = isEmail
                ? await signIn.email({
                      email: trimmedIdentifier,
                      password,
                      callbackURL,
                  })
                : await signIn.username({
                      username: trimmedIdentifier,
                      password,
                  });
            if (error) {
                const errorCode = (error as { code?: string } | null)?.code;
                if (errorCode === "EMAIL_NOT_VERIFIED") {
                    setNeedsVerification(true);
                    setErrors({
                        form: "This account is waiting for email verification.",
                    });
                    return;
                }

                setErrors({ form: error.message ?? "Sign in failed." });
                return;
            }
            trackAction("login-succeeded");
            router.push(destination);
        } catch {
            setErrors({
                form: "Couldn’t sign in. Check your connection and try again.",
            });
        } finally {
            setLoading(false);
        }
    };

    const handleResendVerification = async () => {
        if (!verificationEmail) return;
        setResending(true);
        setResendMessage(null);

        try {
            const { error } = await authClient.sendVerificationEmail({
                email: verificationEmail,
                callbackURL,
            });
            setResendMessage(
                error
                    ? (error.message ??
                          "Could not resend the verification email.")
                    : "Verification email sent again.",
            );
        } catch {
            setResendMessage(
                "Couldn’t connect. Check your connection and try again.",
            );
        } finally {
            setResending(false);
        }
    };

    return (
        <Access
            title="Sign in"
            description={
                <ReturnHint destination={destination}>
                    Your music, catalogued.
                </ReturnHint>
            }
        >
            <AccountForm onSubmit={handleSubmit} noValidate>
                <AccountField
                    name="identifier"
                    label="Email or username"
                    type="text"
                    autoComplete="username"
                    placeholder="you@example.com or handle"
                    value={identifier}
                    error={errors.identifier}
                    onChange={(e) => {
                        setIdentifier(e.target.value);
                        setErrors((prev) => ({
                            ...prev,
                            identifier: undefined,
                            form: undefined,
                        }));
                    }}
                />
                <AccountField
                    name="password"
                    label="Password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    error={errors.password}
                    onChange={(e) => {
                        setPassword(e.target.value);
                        setErrors((prev) => ({
                            ...prev,
                            password: undefined,
                            form: undefined,
                        }));
                    }}
                />
                <Link
                    href="/forgot-password"
                    className="justify-self-end -mt-2"
                >
                    Forgot password?
                </Link>
                {errors.form && (
                    <p role="alert" className="text-body text-danger">
                        {errors.form}
                    </p>
                )}
                {expired && (
                    <p role="alert" className="text-body text-muted">
                        This verification link has expired or is invalid. Enter
                        your email to request a new link.
                    </p>
                )}
                {(needsVerification || expired) && verificationEmail && (
                    <div>
                        <Button
                            tone="secondary"
                            onClick={handleResendVerification}
                            disabled={resending}
                        >
                            {resending
                                ? "Sending again…"
                                : "Resend verification email"}
                        </Button>
                        {resendMessage && (
                            <p
                                role="status"
                                className="text-body text-muted mt-2"
                            >
                                {resendMessage}
                            </p>
                        )}
                    </div>
                )}
                <Button type="submit" disabled={loading}>
                    {loading ? "Signing in…" : "Sign in"}
                </Button>
            </AccountForm>
            <p className="mt-4 text-body text-muted">
                No account? <Link href={signup}>Create one</Link>
            </p>
        </Access>
    );
}

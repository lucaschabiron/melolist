"use client";

import { BrandLogo } from "../../brand-logo";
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

    const profile =
        typeof window === "undefined"
            ? null
            : new URLSearchParams(window.location.search).get("profile");
    // Only resume the fixed local consent page. Never forward a supplied return URL.
    const connect =
        typeof window === "undefined"
            ? null
            : new URLSearchParams(window.location.search).get("connect");
    const next =
        typeof window === "undefined"
            ? null
            : new URLSearchParams(window.location.search).get("next");
    const destination = connect
        ? "/connect/mcp?" + new URLSearchParams(connect).toString()
        : next &&
            /^\/(?:artists|tracks|release-groups)\/[a-f0-9-]{36}$/i.test(next)
          ? next
          : profile && /^[a-z0-9_.]{2,30}$/i.test(profile)
            ? "/profile/" + profile
            : "/";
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
        if (password.length < 6)
            e.password = "Password must be at least 6 characters.";
        return e;
    };

    const handleSubmit = async (ev: React.FormEvent) => {
        ev.preventDefault();
        const v = validate();
        if (Object.keys(v).length) {
            setErrors(v);
            return;
        }
        setLoading(true);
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
        setLoading(false);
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
        router.push(destination);
    };

    const handleResendVerification = async () => {
        if (!verificationEmail) return;
        setResending(true);
        setResendMessage(null);

        const { error } = await authClient.sendVerificationEmail({
            email: verificationEmail,
            callbackURL,
        });

        setResending(false);
        setResendMessage(
            error
                ? (error.message ?? "Could not resend the verification email.")
                : "Verification email sent again.",
        );
    };

    return (
        <div className="min-h-screen flex items-center justify-center bg-canvas p-6">
            <div className="w-full max-w-[400px]">
                <div className="mb-12 flex justify-center">
                    <Link
                        href="/"
                        aria-label="MeloList home"
                        className="inline-block"
                    >
                        <BrandLogo />
                    </Link>
                </div>

                <form onSubmit={handleSubmit} noValidate>
                    <h1 className="text-h3 font-medium text-ink mb-2 tracking-[-0.01em]">
                        Sign in
                    </h1>
                    <p className="text-caption text-muted mb-8 leading-[1.4]">
                        Your music, catalogued.
                    </p>

                    <Field
                        id="identifier"
                        label="Email or username"
                        type="text"
                        autoComplete="username"
                        placeholder="you@example.com or handle"
                        value={identifier}
                        error={errors.identifier}
                        onChange={(v) => {
                            setIdentifier(v);
                            setErrors((er) => ({
                                ...er,
                                identifier: undefined,
                            }));
                        }}
                    />

                    <Field
                        id="password"
                        label="Password"
                        type="password"
                        autoComplete="current-password"
                        placeholder="••••••••"
                        value={password}
                        error={errors.password}
                        onChange={(v) => {
                            setPassword(v);
                            setErrors((er) => ({ ...er, password: undefined }));
                        }}
                    />

                    <div className="flex justify-end -mt-2 mb-6">
                        <Link
                            href="/forgot-password"
                            className="text-caption text-muted hover:text-ink"
                        >
                            Forgot password?
                        </Link>
                    </div>

                    {errors.form && (
                        <div className="text-micro text-muted mb-3">
                            {errors.form}
                        </div>
                    )}
                    {needsVerification && verificationEmail && (
                        <div className="mb-3">
                            <button
                                type="button"
                                onClick={handleResendVerification}
                                disabled={resending}
                                className="text-micro text-ink hover:opacity-70 transition-opacity duration-[120ms] disabled:opacity-40"
                            >
                                {resending
                                    ? "Sending again…"
                                    : "Resend verification email"}
                            </button>
                            {resendMessage && (
                                <div className="text-micro text-muted mt-2">
                                    {resendMessage}
                                </div>
                            )}
                        </div>
                    )}

                    <button
                        type="submit"
                        disabled={loading}
                        className="w-full bg-action text-on-action rounded-control text-body font-medium py-3 transition-opacity duration-[120ms] hover:opacity-[0.92] active:opacity-[0.85] disabled:opacity-40 disabled:cursor-default tracking-[-0.01em]"
                    >
                        {loading ? "Signing in…" : "Sign in"}
                    </button>

                    <div className="flex items-center gap-3 my-6">
                        <hr className="flex-1 h-px border-0 bg-[var(--hairline)]" />
                        <span className="text-caption text-muted">or</span>
                        <hr className="flex-1 h-px border-0 bg-[var(--hairline)]" />
                    </div>

                    <div className="text-center text-caption text-muted">
                        No account?{" "}
                        <Link
                            href="/signup"
                            className="text-ink hover:opacity-70 transition-opacity duration-[120ms]"
                        >
                            Create one
                        </Link>
                    </div>
                </form>
            </div>
        </div>
    );
}

function Field({
    id,
    label,
    type,
    autoComplete,
    placeholder,
    value,
    error,
    onChange,
}: {
    id: string;
    label: string;
    type: string;
    autoComplete: string;
    placeholder: string;
    value: string;
    error?: string;
    onChange: (v: string) => void;
}) {
    return (
        <div className="flex flex-col gap-1 mb-4">
            <label
                htmlFor={id}
                className="text-caption text-muted font-medium tracking-[0.01em]"
            >
                {label}
            </label>
            <input
                id={id}
                type={type}
                autoComplete={autoComplete}
                placeholder={placeholder}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                className={`w-full bg-surface rounded-sm text-ink text-body px-3 py-[11px] transition-colors duration-[120ms] border-[0.5px] ${
                    error ? "border-danger" : "border-edge focus:border-action"
                } placeholder:text-muted`}
            />
            {error && (
                <div className="text-caption text-danger mt-[2px]">{error}</div>
            )}
        </div>
    );
}

"use client";
import { AccountForm } from "../../_ui/account-form";
import { ReturnHint } from "../return-hint";
import { authReturn } from "../return-path";
import { useSearchParams } from "next/navigation";
import { trackAction } from "../../lib/analytics";

import { Access, AccountField } from "../../_ui/access";
import { Button } from "../../_ui/controls";
import { focusInvalid } from "../../_ui/field";
import Link from "next/link";
import { useRef, useState } from "react";
import { signUp } from "../../lib/auth-client";

type FieldErrors = {
    username?: string;
    email?: string;
    password?: string;
    form?: string;
};

export default function SignupPage() {
    const started = useRef(false);
    function start() {
        if (!started.current) trackAction("signup-started");
        started.current = true;
    }
    const [username, setUsername] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [errors, setErrors] = useState<FieldErrors>({});
    const [loading, setLoading] = useState(false);
    const [submitted, setSubmitted] = useState(false);

    const { destination, login } = authReturn(useSearchParams());
    const callbackURL =
        typeof window === "undefined"
            ? undefined
            : new URL(destination, window.location.origin).toString();

    const validate = (): FieldErrors => {
        const e: FieldErrors = {};
        if (username.trim().length < 3)
            e.username = "Choose a username with at least 3 characters.";
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
            e.email = "Enter a valid email address.";
        if (password.length < 8)
            e.password = "Password must be at least 8 characters.";
        return e;
    };

    const handleSubmit = async (ev: React.FormEvent<HTMLFormElement>) => {
        ev.preventDefault();
        if (loading) return;
        const form = ev.currentTarget;
        const normalizedUsername = username.trim().toLowerCase();
        const v = validate();
        if (Object.keys(v).length) {
            setErrors(v);
            focusInvalid(form);
            return;
        }
        setLoading(true);
        setErrors({});
        try {
            const { error } = await signUp.email({
                email: email.trim(),
                password,
                name: normalizedUsername,
                username: normalizedUsername,
                callbackURL,
            });
            if (error) {
                const errorCode = (error as { code?: string } | null)?.code;
                if (errorCode === "USERNAME_IS_ALREADY_TAKEN") {
                    setErrors({
                        username: error.message ?? "Username is taken.",
                    });
                    focusInvalid(form);
                    return;
                }

                setErrors({ form: error.message ?? "Sign up failed." });
                return;
            }
            trackAction("signup-requested");
            setSubmitted(true);
        } catch {
            setErrors({
                form: "Couldn’t create the account. Check your connection and try again.",
            });
        } finally {
            setLoading(false);
        }
    };

    if (submitted)
        return (
            <Access
                title="Check your email or sign in"
                description="If this address can be used to create an account, a verification link will arrive shortly. If you already have an account, sign in instead."
            >
                <Link href={login}>Back to sign in</Link>
            </Access>
        );
    return (
        <Access
            title="Create account"
            description={
                <ReturnHint destination={destination}>
                    Start cataloguing your music.
                </ReturnHint>
            }
        >
            <AccountForm onSubmit={handleSubmit} noValidate>
                <AccountField
                    name="username"
                    label="Username"
                    type="text"
                    autoComplete="username"
                    placeholder="janedoe"
                    value={username}
                    error={errors.username}
                    onChange={(e) => {
                        start();
                        setUsername(e.target.value);
                        setErrors((prev) => ({
                            ...prev,
                            username: undefined,
                            form: undefined,
                        }));
                    }}
                />
                <AccountField
                    name="email"
                    label="Email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    error={errors.email}
                    onChange={(e) => {
                        start();
                        setEmail(e.target.value);
                        setErrors((prev) => ({
                            ...prev,
                            email: undefined,
                            form: undefined,
                        }));
                    }}
                />
                <AccountField
                    name="password"
                    label="Password"
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    error={errors.password}
                    hint="Use at least 8 characters."
                    onChange={(e) => {
                        start();
                        setPassword(e.target.value);
                        setErrors((prev) => ({
                            ...prev,
                            password: undefined,
                            form: undefined,
                        }));
                    }}
                />
                {errors.form && (
                    <p role="alert" className="text-body text-danger">
                        {errors.form}
                    </p>
                )}
                <p id="signup-notice" className="ui-signup-notice">
                    Your profile is public by default. By creating an account,
                    you agree to our{" "}
                    <Link
                        href="/terms"
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        Terms of Use
                        <span className="sr-only"> (opens in a new tab)</span>
                    </Link>{" "}
                    and acknowledge our{" "}
                    <Link
                        href="/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        Privacy Policy
                        <span className="sr-only"> (opens in a new tab)</span>
                    </Link>
                    .
                </p>
                <Button
                    type="submit"
                    disabled={loading}
                    aria-describedby="signup-notice"
                >
                    {loading ? "Creating account…" : "Create account"}
                </Button>
            </AccountForm>
            <p className="mt-4 text-body text-muted">
                Already have an account? <Link href={login}>Sign in</Link>
            </p>
        </Access>
    );
}

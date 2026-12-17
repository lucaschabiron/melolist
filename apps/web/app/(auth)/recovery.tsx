"use client";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { authClient } from "../lib/auth-client";

const input =
    "w-full mt-2 p-3 rounded-xl border border-white/20 bg-white/5 focus:outline-2 focus:outline-[#edc080]";
export default function Recovery({ reset = false }: { reset?: boolean }) {
    const [busy, setBusy] = useState(false),
        [done, setDone] = useState(false),
        [invalid, setInvalid] = useState(false),
        [error, setError] = useState("");
    async function submit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        if (busy) return;
        const data = new FormData(e.currentTarget);
        const newPassword = String(data.get("password") ?? "");
        if (reset && newPassword !== data.get("confirmation"))
            return setError("Passwords don’t match.");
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
        <main className="min-h-screen flex justify-center items-center px-6 py-12">
            <div className="w-full max-w-[390px]">
                <Link
                    href="/"
                    aria-label="MeloList home"
                    className="inline-block"
                >
                    <Image
                        src="/logo-lockup.svg"
                        alt="MeloList"
                        width={142}
                        height={30}
                        className="mb-12"
                        priority
                    />
                </Link>
                <h1 className="text-[30px] font-semibold tracking-tight leading-tight">
                    {invalid
                        ? "Link unavailable"
                        : done
                          ? reset
                              ? "Password updated"
                              : "Check your inbox"
                          : reset
                            ? "Choose a new password"
                            : "Forgot your password?"}
                </h1>
                <p
                    role="status"
                    className="text-[#bebec5] mt-3 mb-7 leading-relaxed"
                >
                    {invalid
                        ? "This link has expired or has already been used. Request a new link to continue."
                        : done
                          ? reset
                              ? "You’re signed out on all devices. Sign in with your new password."
                              : "If an account matches that email, you’ll receive a reset link. Check your spam folder too. The link expires in 30 minutes."
                          : reset
                            ? "Use 8–128 characters. Changing your password signs you out on all devices."
                            : "Enter your account email and we’ll send you a link to reset your password."}
                </p>
                {!invalid && !done && (
                    <form onSubmit={submit} className="flex flex-col gap-5">
                        {reset ? (
                            <>
                                <label>
                                    New password
                                    <input
                                        className={input}
                                        name="password"
                                        autoComplete="new-password"
                                        type="password"
                                        required
                                        minLength={8}
                                        maxLength={128}
                                    />
                                </label>
                                <label>
                                    Confirm password
                                    <input
                                        className={input}
                                        name="confirmation"
                                        autoComplete="new-password"
                                        type="password"
                                        required
                                        minLength={8}
                                        maxLength={128}
                                    />
                                </label>
                            </>
                        ) : (
                            <label>
                                Email
                                <input
                                    className={input}
                                    name="email"
                                    type="email"
                                    autoComplete="email"
                                    required
                                />
                            </label>
                        )}
                        {error && (
                            <p role="alert" className="text-[#ffaba4]">
                                {error}
                            </p>
                        )}
                        <button
                            disabled={busy}
                            className="cursor-pointer rounded-full bg-white text-black py-3 font-semibold disabled:opacity-60"
                        >
                            {busy
                                ? "Please wait…"
                                : reset
                                  ? "Reset password"
                                  : "Send reset link"}
                        </button>
                    </form>
                )}
                {invalid && (
                    <Link
                        className="block text-[#edc080] underline mb-4"
                        href="/forgot-password"
                    >
                        Request a new link
                    </Link>
                )}
                {done && !reset && (
                    <button
                        className="cursor-pointer text-[#edc080]"
                        onClick={() => setDone(false)}
                    >
                        Try another email
                    </button>
                )}
                <Link
                    className="block mt-7 text-sm underline underline-offset-4"
                    href="/login"
                >
                    Back to sign in
                </Link>
            </div>
        </main>
    );
}

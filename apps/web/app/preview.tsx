"use client";
import { Main } from "./_ui/page";
import { useState } from "react";
import { useSearchParams, usePathname } from "next/navigation";
import { BrandLogo } from "./brand-logo";
import { useSession } from "./lib/auth-client";
import { authReturn } from "./(auth)/return-path";

function DemoButton({
    destination = "/",
    compact = false,
}: {
    destination?: string;
    compact?: boolean;
}) {
    const [pending, setPending] = useState(false);
    const [failed, setFailed] = useState(false);
    async function enter() {
        if (pending) return;
        setPending(true);
        setFailed(false);
        try {
            const response = await fetch("/api/auth/demo", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: "{}",
                redirect: "error",
            });
            if (!response.ok || !(await response.json()).ok) throw new Error();
            window.location.assign(destination);
        } catch {
            setFailed(true);
            setPending(false);
        }
    }
    return (
        <>
            <button
                type="button"
                disabled={pending}
                onClick={enter}
                className={
                    compact
                        ? "cursor-pointer font-semibold underline underline-offset-3"
                        : "w-full rounded-control bg-action px-6 py-3 text-body font-medium text-on-action hover:bg-action-hover cursor-pointer disabled:opacity-70"
                }
            >
                {pending
                    ? "Opening…"
                    : compact
                      ? "Open demo"
                      : "Sign in to demo"}
            </button>
            {failed && (
                <span role="alert" className="block text-caption">
                    Demo unavailable. Try again in a minute.
                </span>
            )}
        </>
    );
}
export function PreviewBanner({ number }: { number: string }) {
    const { data, isPending } = useSession();
    const path = usePathname();
    return (
        <aside
            aria-label="Preview environment"
            className="flex flex-wrap items-center justify-center gap-x-4 bg-tint text-ink border-b border-line px-3 py-2 text-caption"
        >
            <span>
                <strong>Preview #{number}</strong> · Temporary data
            </span>
            {!isPending && !data && (path === "/" || path === "/welcome") && (
                <DemoButton compact />
            )}
        </aside>
    );
}
export function PreviewLogin() {
    const { destination } = authReturn(useSearchParams());
    return (
        <Main className="mx-auto flex min-h-[85svh] max-w-[410px] flex-col justify-center px-6 py-12">
            <BrandLogo width={126} />
            <h1 className="mt-12 mb-3 text-h2 font-semibold leading-tight tracking-tight">
                Explore the demo
            </h1>
            <p className="mb-6 text-body leading-relaxed text-muted">
                Try a private library with 12 albums, reviews and two friends in
                your feed. Changes stay in this preview. Use sample data only.
            </p>
            <DemoButton destination={destination} />
            <p className="mt-4 text-caption text-muted">
                No email or password needed. Signing out ends access to this
                library.
            </p>
        </Main>
    );
}

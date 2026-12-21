"use client";
import { Access } from "./_ui/access";
import { Button } from "./_ui/controls";
import { useState } from "react";
import { useSearchParams, usePathname } from "next/navigation";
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
            <Button
                tone={compact ? "quiet" : "primary"}
                disabled={pending}
                onClick={enter}
                className={
                    compact
                        ? "text-caption font-semibold underline underline-offset-3"
                        : "w-full"
                }
            >
                {pending
                    ? "Opening…"
                    : compact
                      ? "Open demo"
                      : "Sign in to demo"}
            </Button>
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
        <Access
            title="Explore the demo"
            description="Try a private library with 12 albums, reviews and two friends in your feed. Changes stay in this preview. Use sample data only."
        >
            <DemoButton destination={destination} />
            <p className="mt-4 text-caption text-muted">
                No email or password needed. Signing out ends access to this
                library.
            </p>
        </Access>
    );
}

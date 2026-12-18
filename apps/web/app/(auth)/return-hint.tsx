"use client";

import { useEffect, useState, type ReactNode } from "react";

// The optional title is display-only. The email callback always uses the
// validated path and also works when it opens in another browser.
export function ReturnHint({
    destination,
    children,
}: {
    destination: string;
    children: ReactNode;
}) {
    const [context, setContext] = useState<{
        target: string;
        title: string;
    } | null>(null);
    useEffect(() => {
        try {
            const value = JSON.parse(
                sessionStorage.getItem("melolist.return") ?? "null",
            );
            if (
                typeof value?.title === "string" &&
                value.target === destination
            )
                setContext(value);
        } catch {
            /* Optional context. */
        }
    }, [destination]);
    if (destination.includes("?tab=rankings&kind="))
        return (
            <>
                Sign in to see this member’s{" "}
                {destination.endsWith("tracks") ? "track" : "album"} ranking if
                it’s shared with you.
            </>
        );
    if (!destination.startsWith("/albums/")) return <>{children}</>;
    return (
        <>
            You’ll return to{" "}
            {context?.target === destination ? (
                <bdi style={{ overflowWrap: "anywhere" }}>{context.title}</bdi>
            ) : (
                "this album"
            )}{" "}
            to rate or review it.
        </>
    );
}

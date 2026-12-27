"use client";
import { apiBaseUrl } from "../../lib/config";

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
        if (!destination.startsWith("/albums/")) return;
        try {
            const value = JSON.parse(
                sessionStorage.getItem("melolist.return") ?? "null",
            );
            if (
                typeof value?.title === "string" &&
                value.target === destination
            ) {
                setContext(value);
                return;
            }
        } catch {
            /* Optional context. */
        }
        // Featured records are resolved on the server. In a new tab there
        // is no local hint either. Only use the matching public title.
        const controller = new AbortController();
        const id = destination.split("?")[0]!.slice("/albums/".length);
        const url = new URL("catalog/public/album", apiBaseUrl);
        url.searchParams.set("key", id);
        void fetch(url, { credentials: "omit", signal: controller.signal })
            .then((response) => (response.ok ? response.json() : null))
            .then((data) => {
                if (
                    !controller.signal.aborted &&
                    data?.album?.id === id &&
                    typeof data.album.title === "string"
                )
                    setContext({
                        target: destination,
                        title: data.album.title,
                    });
            })
            .catch(() => {
                /* The generic hint and account flow remain available offline. */
            });
        return () => controller.abort();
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
            {destination.endsWith("?action=listen")
                ? "to log a listen."
                : destination.endsWith("?action=review")
                  ? "to write a review."
                  : destination.endsWith("?action=rate")
                    ? "to rate it."
                    : "to rate or review it."}
        </>
    );
}

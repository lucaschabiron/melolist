"use client";
import { useEffect, useState } from "react";
import { request } from "./request";

export function useAudience() {
    const [audience, setAudience] = useState<
        "public" | "private" | "loading" | "error"
    >("loading");
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        let controller: AbortController | undefined;
        const refresh = () => {
            controller?.abort();
            controller = new AbortController();
            const { signal } = controller;
            setAudience("loading");
            void request<{ isPrivate?: boolean }>(
                "users/me",
                "GET",
                undefined,
                signal,
            )
                .then((me) => {
                    if (!signal.aborted)
                        setAudience(
                            typeof me.isPrivate !== "boolean"
                                ? "error"
                                : me.isPrivate
                                  ? "private"
                                  : "public",
                        );
                })
                .catch(() => {
                    if (!signal.aborted) setAudience("error");
                });
        };
        refresh();
        window.addEventListener("focus", refresh);
        return () => {
            controller?.abort();
            window.removeEventListener("focus", refresh);
        };
    }, [retry]);
    const ready = audience === "private" || audience === "public";

    return { audience, ready, retry: () => setRetry((n) => n + 1) };
}

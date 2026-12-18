"use client";
import { useSyncExternalStore } from "react";
import { useSession } from "../lib/auth-client";
import { isProvider, type Provider } from "./links";

const subscribe = () => () => {};

// The header may finish loading the session before a streamed page hydrates.
// Match the server's pending state on that first render.
export function useStreamingService(): Provider | "ask" | undefined {
    const { data, isPending } = useSession();
    const hydrated = useSyncExternalStore(
        subscribe,
        () => true,
        () => false,
    );
    if (!hydrated || isPending) return undefined;
    const value = data?.user.streamingService;
    return isProvider(value) ? value : "ask";
}

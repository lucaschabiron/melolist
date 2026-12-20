"use client";
import { useHydratedSession } from "../lib/auth-client";
import { isProvider, type Provider } from "./links";

export function useStreamingService(): Provider | "ask" | undefined {
    const { data, isPending } = useHydratedSession();
    if (isPending) return undefined;
    const value = data?.user.streamingService;
    return isProvider(value) ? value : "ask";
}

"use client";

import { useSyncExternalStore } from "react";

type Choice = "allow" | "block" | "ask";
const key = "melolist.apple-previews.v1";
const changed = "melolist:apple-previews";
let temporary: string | null | undefined;

// Clamp the day to the last day of the destination month, including leap years.
export function sixMonthsFrom(start: number) {
    const end = new Date(start);
    const day = end.getUTCDate();
    end.setUTCMonth(end.getUTCMonth() + 7, 0);
    return end.setUTCDate(Math.min(day, end.getUTCDate()));
}

export function previewDecision(raw: string | null, now: number) {
    if (!raw) return null;
    try {
        const { choice, savedAt } = JSON.parse(raw);
        if (
            (choice !== "allow" && choice !== "block") ||
            !Number.isSafeInteger(savedAt) ||
            savedAt > now
        )
            return null;
        const expires = sixMonthsFrom(savedAt);
        return expires > now ? { choice: choice as Choice, expires } : null;
    } catch {
        return null;
    }
}

function read() {
    if (temporary !== undefined) return temporary;
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

export function setPreviewChoice(choice: Choice) {
    const value =
        choice === "ask"
            ? null
            : JSON.stringify({ choice, savedAt: Date.now() });
    try {
        if (value) window.localStorage.setItem(key, value);
        else window.localStorage.removeItem(key);
        temporary = undefined;
    } catch {
        // Never leave an old grant active after a failed change (e.g. quota).
        try {
            window.localStorage.removeItem(key);
        } catch {
            /* Storage is disabled. */
        }
        temporary = value;
    }
    window.dispatchEvent(new Event(changed));
}

function subscribe(notify: () => void) {
    let timer: number | undefined;
    function refresh() {
        window.clearTimeout(timer);
        const now = Date.now();
        const raw = read();
        const decision = previewDecision(raw, now);
        if (raw && !decision) {
            // Discard expired or invalid choices on first use, outside render.
            if (temporary !== undefined) temporary = undefined;
            else {
                try {
                    if (window.localStorage.getItem(key) === raw)
                        window.localStorage.removeItem(key);
                } catch {
                    /* A stale record never grants permission. */
                }
            }
        }
        if (decision) {
            // Browser timers cannot span six months in a single call.
            timer = window.setTimeout(
                refresh,
                Math.min(decision.expires - now, 2_147_483_647),
            );
        }
        notify();
    }
    function sync(event: StorageEvent) {
        if (event.key !== key && event.key !== null) return;
        temporary = undefined;
        refresh();
    }
    window.addEventListener(changed, refresh);
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    refresh();
    return () => {
        window.clearTimeout(timer);
        window.removeEventListener(changed, refresh);
        window.removeEventListener("storage", sync);
        window.removeEventListener("pageshow", refresh);
        document.removeEventListener("visibilitychange", refresh);
    };
}

function snapshot() {
    return previewDecision(read(), Date.now())?.choice ?? "ask";
}

export function usePreviewChoice() {
    const choice = useSyncExternalStore(
        subscribe,
        snapshot,
        () => "ask" as const,
    );
    return { choice, temporary: temporary !== undefined };
}

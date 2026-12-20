"use client";
import { useEffect, useSyncExternalStore } from "react";

const modes = ["system", "light", "dark"] as const;
type Mode = (typeof modes)[number];
const key = "melolist.theme";
const event = "melolist-theme-change";
function current(): Mode {
    const mode = document.documentElement.dataset.preference;
    return mode === "dark" || mode === "light" ? mode : "system";
}
function apply(mode: Mode) {
    const root = document.documentElement;
    root.dataset.preference = mode;
    root.dataset.theme =
        mode === "system"
            ? matchMedia("(prefers-color-scheme: dark)").matches
                ? "dark"
                : "light"
            : mode;
    document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute(
            "content",
            getComputedStyle(root).getPropertyValue("--color-canvas").trim(),
        );
    window.dispatchEvent(new Event(event));
}
function change(mode: Mode) {
    apply(mode);
    try {
        localStorage.setItem(key, mode);
    } catch {
        /* Keep the choice for this tab. */
    }
}
function subscribe(update: () => void) {
    window.addEventListener(event, update);
    return () => window.removeEventListener(event, update);
}
export function ThemeSync() {
    useEffect(() => {
        const dark = matchMedia("(prefers-color-scheme: dark)");
        const sync = () => apply(current());
        const storage = (e: StorageEvent) => {
            if (e.key !== key && e.key !== null) return;
            apply(
                e.newValue === "dark" || e.newValue === "light"
                    ? e.newValue
                    : "system",
            );
        };
        sync();
        dark.addEventListener("change", sync);
        window.addEventListener("storage", storage);
        return () => {
            dark.removeEventListener("change", sync);
            window.removeEventListener("storage", storage);
        };
    }, []);
    return null;
}
export function Appearance() {
    const preference = useSyncExternalStore(subscribe, current, () => "system");
    return (
        <fieldset>
            <legend className="text-h2 font-semibold tracking-tight">
                Appearance
            </legend>
            <p>Choose a theme for this browser. System follows your device.</p>
            <div className="mt-4 flex gap-2">
                {modes.map((mode) => (
                    <label
                        key={mode}
                        className="flex items-center justify-center cursor-pointer gap-1.5 min-h-11 rounded-control border px-2 sm:px-4 text-caption sm:text-body font-medium border-edge has-checked:bg-tint has-checked:border-action has-checked:text-action"
                    >
                        <input
                            type="radio"
                            name="theme"
                            value={mode}
                            checked={mode === preference}
                            onChange={() => change(mode)}
                        />
                        {mode[0]!.toUpperCase() + mode.slice(1)}
                    </label>
                ))}
            </div>
        </fieldset>
    );
}

export function ThemeShortcut() {
    const dark = useSyncExternalStore(
        subscribe,
        () => document.documentElement.dataset.theme === "dark",
        () => false,
    );
    return (
        <button
            type="button"
            className="flex items-center gap-2.5 w-full min-h-11 rounded-sm px-3 text-caption font-medium text-ink cursor-pointer hover:bg-ink/5"
            onClick={() => change(dark ? "light" : "dark")}
        >
            <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                aria-hidden="true"
            >
                {dark ? (
                    <>
                        <circle cx="12" cy="12" r="4" />
                        <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
                    </>
                ) : (
                    <path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z" />
                )}
            </svg>
            {dark ? "Use light mode" : "Use dark mode"}
        </button>
    );
}

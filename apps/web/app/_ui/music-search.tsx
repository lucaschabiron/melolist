import type { ComponentProps } from "react";

// API scope, URL filter and visible label are deliberately kept together.
export const searchCategories = [
    { scope: "all", filter: "all", label: "Top" },
    { scope: "artists", filter: "artists", label: "Artists" },
    { scope: "releases", filter: "albums", label: "Albums" },
    { scope: "songs", filter: "songs", label: "Tracks" },
    { scope: "users", filter: "listeners", label: "Listeners" },
] as const;

export function MusicSearchInput(props: ComponentProps<"input">) {
    return (
        <input
            type="search"
            name="q"
            aria-label="Search music and listeners"
            placeholder="Artist, album, track or @name…"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
            maxLength={100}
            {...props}
        />
    );
}

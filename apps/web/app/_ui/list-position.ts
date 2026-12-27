import type { MouseEvent } from "react";

export type RowPosition = { path: string; top: number; id?: string };

// Use the visible title even if the click landed on its duplicate cover link.
export function rowPosition(event: MouseEvent): RowPosition | null {
    if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
    )
        return null;
    const link = event.target.closest<HTMLAnchorElement>(
        "a[href^='/albums/'],a[href^='/tracks/'],a[href^='/artists/'],a[href^='/library?view=diary&album=']",
    );
    if (!link) return null;
    const title =
        link.getAttribute("aria-hidden") === "true"
            ? link
                  .closest("article")
                  ?.querySelector("a[href^='/albums/']:not([aria-hidden])")
            : link;
    return {
        path: link.pathname,
        id: title?.id || undefined,
        top: (title ?? link).getBoundingClientRect().top,
    };
}

// Run after the saved filter, view and batch size are rendered.
export function restoreRow(container: HTMLElement | null, point: RowPosition) {
    const target = Array.from(
        container?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? [],
    ).find(
        (link) =>
            link.tabIndex >= 0 &&
            link.pathname === point.path &&
            (!point.id || link.id === point.id),
    );
    if (!target) return;
    target.focus({ preventScroll: true });
    const top =
        point.top >= 0 && point.top < innerHeight ? point.top : innerHeight / 2;
    window.scrollBy(0, target.getBoundingClientRect().top - top);
}

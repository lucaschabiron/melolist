"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";

// Navigation links keep their native Tab order, modified clicks and URLs.
// A details element also stays operable before the page hydrates.
export function LinkDropdown({
    name,
    summary,
    children,
}: {
    name?: string;
    summary: ReactNode;
    children: ReactNode;
}) {
    const menu = useRef<HTMLDetailsElement>(null);
    const path = usePathname();
    useEffect(() => {
        const node = menu.current!;
        node.open = false;
        function outside(event: Event) {
            if (node.open && !node.contains(event.target as Node))
                node.open = false;
        }
        document.addEventListener("pointerdown", outside);
        document.addEventListener("focusin", outside);
        return () => {
            document.removeEventListener("pointerdown", outside);
            document.removeEventListener("focusin", outside);
        };
    }, [path]);
    return (
        <details
            ref={menu}
            name={name}
            onClick={(event) => {
                if (
                    event.target instanceof Element &&
                    event.target.closest("a[href]")
                ) {
                    if (event.detail === 0)
                        event.currentTarget.querySelector("summary")?.focus();
                    event.currentTarget.open = false;
                }
            }}
            onKeyDown={(event) => {
                if (event.key === "Escape" && event.currentTarget.open) {
                    event.preventDefault();
                    event.currentTarget.open = false;
                    event.currentTarget.querySelector("summary")?.focus();
                }
            }}
        >
            <summary>{summary}</summary>
            <div>{children}</div>
        </details>
    );
}

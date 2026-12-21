"use client";

import Link from "next/link";
import type { ReactNode } from "react";

// Local sections share a mounted page (including unsaved form state).
// Native history updates useSearchParams and preserves Back and Forward.
// Modified clicks, copying and opening in another tab use the real href.
export function SectionLink({
    href,
    current,
    anchor,
    children,
}: {
    href: string;
    current?: boolean;
    anchor?: string;
    children: ReactNode;
}) {
    return (
        <Link
            href={href}
            prefetch={false}
            aria-current={current ? "page" : undefined}
            onNavigate={(event) => {
                if (new URL(href, location.href).pathname !== location.pathname)
                    return;
                event.preventDefault();
                if (
                    href !==
                    location.pathname + location.search + location.hash
                )
                    history.pushState(null, "", href);
                if (anchor) {
                    const nav = document.getElementById(anchor);
                    nav?.scrollIntoView({ block: "start" });
                    const links = Array.from(
                        nav?.querySelectorAll<HTMLAnchorElement>("a[href]") ??
                            [],
                    );
                    links
                        .find((a) => a.href === location.href)
                        ?.focus({ preventScroll: true });
                }
            }}
        >
            {children}
        </Link>
    );
}

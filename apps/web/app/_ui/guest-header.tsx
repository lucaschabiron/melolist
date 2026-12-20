"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Icon } from "./icons";
import { SiteHeader } from "./site-header";

export function GuestHeader({
    children,
    pending,
}: {
    children: ReactNode;
    pending?: boolean;
}) {
    return (
        <SiteHeader guest pending={pending}>
            <Explore />
            <div className="ui-guest-actions">{children}</div>
        </SiteHeader>
    );
}

const moreLinks = [
    ["/charts", "Community charts", "Charts"],
    ["/community", "Latest reviews", "Reviews"],
    ["/guides", "Guides", "Guides"],
] as const;

function Explore() {
    const path = usePathname();
    const menu = useRef<HTMLDetailsElement>(null);
    const current = (href: string) =>
        path === href || path.startsWith(href + "/") ? "page" : undefined;
    const active = moreLinks.find(([href]) => current(href));
    useEffect(() => {
        const node = menu.current!;
        node.open = false;
        function outside(event: Event) {
            if (!node.contains(event.target as Node)) node.open = false;
        }
        document.addEventListener("pointerdown", outside);
        document.addEventListener("focusin", outside);
        return () => {
            document.removeEventListener("pointerdown", outside);
            document.removeEventListener("focusin", outside);
        };
    }, [path]);
    return (
        <nav className="ui-explore" aria-label="Explore">
            <Link href="/discover" aria-current={current("/discover")}>
                Discover
            </Link>
            <Link href="/new-releases" aria-current={current("/new-releases")}>
                New releases
            </Link>
            <details
                ref={menu}
                onKeyDown={(e) => {
                    if (e.key === "Escape" && e.currentTarget.open) {
                        e.preventDefault();
                        e.currentTarget.open = false;
                        e.currentTarget.querySelector("summary")?.focus();
                    }
                }}
            >
                <summary data-active={!!active} aria-label={active?.[1]}>
                    {active ? (
                        <>
                            <span className="ui-explore-full">{active[1]}</span>
                            <span className="ui-explore-short">
                                {active[2]}
                            </span>
                        </>
                    ) : (
                        "More"
                    )}
                    <Icon name="chev-down" size={14} />
                </summary>
                <div>
                    {moreLinks.map(([href, label]) => (
                        <Link
                            key={href}
                            href={href}
                            aria-current={current(href)}
                            onClick={() => {
                                menu.current!.open = false;
                            }}
                        >
                            {label}
                        </Link>
                    ))}
                </div>
            </details>
        </nav>
    );
}

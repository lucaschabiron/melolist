"use client";
import type { ReactNode } from "react";
import { LinkDropdown } from "./link-dropdown";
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
    const current = (href: string) =>
        path === href || path.startsWith(href + "/") ? "page" : undefined;
    const active = moreLinks.find(([href]) => current(href));
    return (
        <nav className="ui-explore" aria-label="Explore">
            <Link href="/discover" aria-current={current("/discover")}>
                Discover
            </Link>
            <Link href="/new-releases" aria-current={current("/new-releases")}>
                New releases
            </Link>
            <LinkDropdown
                summary={
                    <>
                        {active ? (
                            <>
                                <span className="ui-explore-full">
                                    {active[1]}
                                </span>
                                <span className="ui-explore-short">
                                    {active[2]}
                                </span>
                            </>
                        ) : (
                            "More"
                        )}
                        <Icon name="chev-down" size={14} />
                    </>
                }
            >
                {moreLinks.map(([href, label]) => (
                    <Link key={href} href={href} aria-current={current(href)}>
                        {label}
                    </Link>
                ))}
            </LinkDropdown>
        </nav>
    );
}

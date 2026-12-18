"use client";
import { createContext, useContext, type ComponentProps } from "react";
import { usePathname } from "next/navigation";
import { Header } from "../(app)/header";
import { memberPath } from "../../lib/catalog-links";
import Link from "next/link";
import { useSession } from "../lib/auth-client";
import css from "./public.module.css";

export function Member({ target }: { target?: string }) {
    const { data } = useSession();
    if (!target)
        return data?.user ? (
            <Link className={css.cta} href="/">
                My feed →
            </Link>
        ) : (
            <div className={css.member}>
                <Link href="/login">Sign in</Link>
                <Link href="/signup" className={css.cta}>
                    Join free
                </Link>
            </div>
        );
    const query = target.startsWith("/profile/")
        ? "profile=" + encodeURIComponent(target.slice(9))
        : "next=" + encodeURIComponent(target);
    const action = target.startsWith("/profile/")
        ? "follow"
        : target.startsWith("/release-groups/")
          ? "rate or review"
          : "save";
    return (
        <Link
            className={css.cta}
            href={data?.user ? target : "/login?" + query}
        >
            {data?.user ? "Open in my account →" : "Sign in to " + action}
        </Link>
    );
}

const SignedIn = createContext(false);
export function Catalogue({
    children,
    guest,
}: {
    children: React.ReactNode;
    guest: React.ReactNode;
}) {
    const { data } = useSession();
    const pathname = usePathname();
    const member = !!data?.user;
    return (
        <SignedIn.Provider value={member}>
            {member ? (
                <>
                    <Header />
                    <div className={css.site}>
                        <nav className={css.explore} aria-label="Explore">
                            {[
                                "Discover",
                                "Charts",
                                "New releases",
                                "Community",
                                "Guides",
                            ].map((label) => {
                                const href =
                                    "/" + label.toLowerCase().replace(" ", "-");
                                return (
                                    <Link
                                        key={href}
                                        href={href}
                                        aria-current={
                                            pathname === href ||
                                            pathname.startsWith(href + "/")
                                                ? "page"
                                                : undefined
                                        }
                                    >
                                        {label === "Discover"
                                            ? "Overview"
                                            : label}
                                    </Link>
                                );
                            })}
                        </nav>
                    </div>
                </>
            ) : (
                <div className={css.guest}>
                    <div className={css.site}>{guest}</div>
                </div>
            )}
            {children}
        </SignedIn.Provider>
    );
}

export function CatalogLink({ href, ...props }: ComponentProps<typeof Link>) {
    const member = useContext(SignedIn);
    return (
        <Link
            {...props}
            href={member && typeof href === "string" ? memberPath(href) : href}
        />
    );
}

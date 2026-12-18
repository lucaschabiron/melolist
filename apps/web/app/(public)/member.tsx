"use client";
import { createContext, useContext, type ComponentProps } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Header } from "../(app)/header";
import { authReturn } from "../(auth)/return-path";
import { memberPath } from "../../lib/catalog-links";
import Link from "next/link";
import { useSession } from "../lib/auth-client";
import css from "./public.module.css";

export function Member({
    target,
    albumTitle,
}: {
    target?: string;
    albumTitle?: string;
}) {
    const { data } = useSession();
    const preview = useContext(VisitorPreview);
    const path = memberPath(usePathname());
    const links = authReturn(
        new URLSearchParams(path.startsWith("/albums/") ? { next: path } : {}),
    );
    if (!target)
        return data?.user && !preview ? (
            <Link className={css.cta} href="/">
                My feed →
            </Link>
        ) : (
            <div className={css.member}>
                <Link href={links.login}>Sign in</Link>
                <Link href={links.signup} className={css.cta}>
                    Join free
                </Link>
            </div>
        );
    const query = target.startsWith("/profile/")
        ? "profile=" + encodeURIComponent(target.slice(9))
        : "next=" + encodeURIComponent(target);
    const action = target.startsWith("/profile/")
        ? "follow"
        : target.startsWith("/albums/")
          ? "rate or review"
          : "save";
    return (
        <Link
            className={css.cta}
            href={data?.user && !preview ? target : "/login?" + query}
            onClick={() => {
                if (!albumTitle || data?.user) return;
                try {
                    sessionStorage.setItem(
                        "melolist.return",
                        JSON.stringify({ target, title: albumTitle }),
                    );
                } catch {
                    /* The validated return path works without storage. */
                }
            }}
        >
            {data?.user && !preview
                ? "Open in my account →"
                : "Sign in to " + action}
        </Link>
    );
}

const SignedIn = createContext(false);
const VisitorPreview = createContext(false);
export function Catalogue({
    children,
    guest,
}: {
    children: React.ReactNode;
    guest: React.ReactNode;
}) {
    const { data } = useSession();
    const pathname = usePathname();
    // A visitor sees the same anonymous /listener payload and public links.
    // Preview only changes the chrome, never which data the API returns.
    const params = useSearchParams();
    const preview =
        pathname.startsWith("/listener/") && params.get("preview") === "1";
    const member = !!data?.user && !preview;
    return (
        <VisitorPreview.Provider value={preview}>
            <SignedIn.Provider value={member}>
                {preview && (
                    <div className={css.preview}>
                        Public visitor preview{" "}
                        <Link href={memberPath(pathname)}>
                            Back to profile →
                        </Link>
                    </div>
                )}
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
                                        "/" +
                                        label.toLowerCase().replace(" ", "-");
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
        </VisitorPreview.Provider>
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

"use client";
import {
    createContext,
    useContext,
    useEffect,
    useRef,
    type ComponentProps,
} from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Header } from "../(app)/header";
import { authReturn } from "../(auth)/return-path";
import { memberPath } from "../../lib/catalog-links";
import Link from "next/link";
import { useHydratedSession } from "../lib/auth-client";
import css from "./public.module.css";

export function Member({
    target,
    albumTitle,
}: {
    target?: string;
    albumTitle?: string;
}) {
    const { data } = useHydratedSession();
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

const moreLinks = [
    ["/charts", "Charts"],
    ["/community", "Community"],
    ["/guides", "Guides"],
] as const;

export function Explore({ member = false }: { member?: boolean }) {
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
        <nav className={css.explore} aria-label="Explore">
            <Link href="/discover" aria-current={current("/discover")}>
                {member ? "Overview" : "Discover"}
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
                <summary data-active={!!active}>
                    More
                    {active && (
                        <span className="sr-only">, {active[1]} selected</span>
                    )}
                    <svg
                        aria-hidden
                        width="14"
                        height="14"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.7"
                    >
                        <path d="m3 6 5 5 5-5" />
                    </svg>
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

const SignedIn = createContext(false);
const VisitorPreview = createContext(false);
export function Catalogue({
    children,
    guest,
}: {
    children: React.ReactNode;
    guest: React.ReactNode;
}) {
    const { data } = useHydratedSession();
    const pathname = usePathname();
    // A visitor sees the same anonymous /listener payload and public links.
    // Preview only changes the chrome, never which data the API returns.
    const params = useSearchParams();
    const preview =
        pathname.startsWith("/listener/") && params.get("preview") === "1";
    const member = !!data?.user && !preview;
    const searching =
        pathname === "/discover" && (params.get("q")?.trim().length ?? 0) >= 2;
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
                        {!searching && (
                            <div className={css.site}>
                                <Explore member />
                            </div>
                        )}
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

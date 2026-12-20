"use client";
import {
    createContext,
    useContext,
    useEffect,
    useLayoutEffect,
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
    const destination = target ?? path;
    const links = authReturn(
        new URLSearchParams(
            destination.startsWith("/profile/")
                ? { profile: destination.slice(9) }
                : { next: destination },
        ),
    );
    function rememberAlbum() {
        if (data?.user || !destination.startsWith("/albums/")) return;
        const title =
            albumTitle ?? document.querySelector("main h1")?.textContent;
        if (!title) return;
        try {
            sessionStorage.setItem(
                "melolist.return",
                JSON.stringify({ target: destination, title }),
            );
        } catch {
            // The validated return path also works without storage.
        }
    }
    if (!target)
        return data?.user && !preview ? (
            <Link
                className={"ui-button " + css.cta}
                data-tone="primary"
                href="/"
            >
                My feed →
            </Link>
        ) : (
            <div className={css.member}>
                <Link href={links.login} onClick={rememberAlbum}>
                    Sign in
                </Link>
                <Link
                    href={links.signup}
                    onClick={rememberAlbum}
                    className={"ui-button " + css.cta}
                    data-tone="primary"
                >
                    Join free
                </Link>
            </div>
        );
    const action = target.startsWith("/profile/")
        ? "follow"
        : target.startsWith("/albums/")
          ? "rate or review"
          : "save";
    return (
        <Link
            className={"ui-button " + css.cta}
            data-tone="primary"
            href={data?.user && !preview ? target : links.login}
            onClick={rememberAlbum}
        >
            {data?.user && !preview
                ? "Open in my account →"
                : "Sign in to " + action}
        </Link>
    );
}

const moreLinks = [
    ["/charts", "Community charts"],
    ["/community", "Latest reviews"],
    ["/guides", "Guides"],
] as const;

export function Explore() {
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
                <summary data-active={!!active}>
                    {active?.[1] ?? "More"}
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
    footer,
    guest,
}: {
    children: React.ReactNode;
    footer: React.ReactNode;
    guest: React.ReactNode;
}) {
    const { data, isPending } = useHydratedSession();
    const pathname = usePathname();
    // A visitor sees the same anonymous /listener payload and public links.
    // Preview only changes the chrome, never which data the API returns.
    const params = useSearchParams();
    const preview =
        pathname.startsWith("/listener/") && params.get("preview") === "1";
    const member = !!data?.user && !preview;
    const contents = useRef<HTMLDivElement>(null);
    const pending = isPending && !preview;
    useLayoutEffect(() => {
        if (pending) return;
        const { catalogueReturn: saved, ...state } = history.state ?? {};
        if (!saved || saved.page !== location.href || saved.member !== member)
            return;
        const links = Array.from(
            contents.current?.querySelectorAll<HTMLAnchorElement>(
                "main a[href]",
            ) ?? [],
        );
        const target = links.filter((a) => a.href === saved.href)[saved.index];
        if (!target) return;
        history.replaceState(state, "");
        requestAnimationFrame(() => {
            if (!target.isConnected) return;
            target.focus({ preventScroll: true });
            window.scrollBy(0, target.getBoundingClientRect().top - saved.top);
        });
    }, [pathname, params, pending, member]);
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
                    <Header />
                ) : (
                    <div className={css.guest} data-pending={pending}>
                        <div className={"ui-frame " + css.site}>{guest}</div>
                    </div>
                )}
                <div
                    className={"ui-frame " + css.site}
                    ref={contents}
                    data-pending={pending}
                    onClickCapture={(event) => {
                        if (
                            !(event.target instanceof Element) ||
                            event.button ||
                            event.metaKey ||
                            event.ctrlKey ||
                            event.shiftKey ||
                            event.altKey
                        )
                            return;
                        const link =
                            event.target.closest<HTMLAnchorElement>(
                                "main a[href]",
                            );
                        if (
                            !link ||
                            link.origin !== location.origin ||
                            link.pathname === location.pathname
                        )
                            return;
                        const links = Array.from(
                            event.currentTarget.querySelectorAll<HTMLAnchorElement>(
                                "main a[href]",
                            ),
                        ).filter((a) => a.href === link.href);
                        history.replaceState(
                            {
                                ...history.state,
                                catalogueReturn: {
                                    page: location.href,
                                    member,
                                    href: link.href,
                                    index: links.indexOf(link),
                                    top: link.getBoundingClientRect().top,
                                },
                            },
                            "",
                        );
                    }}
                >
                    {children}
                    {!member && footer}
                </div>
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

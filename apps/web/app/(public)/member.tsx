"use client";
import {
    createContext,
    useContext,
    useLayoutEffect,
    useRef,
    type ComponentProps,
} from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Icon } from "../_ui/icons";
import { ActionLink } from "../_ui/controls";
import { SiteFooter } from "../_ui/site-footer";
import { GuestHeader } from "../_ui/guest-header";
import { Header } from "../(app)/header";
import { authReturn, type AlbumIntent } from "../(auth)/return-path";
import { memberPath } from "../../lib/catalog-links";
import Link from "next/link";
import { useHydratedSession } from "../lib/auth-client";
import { PendingSearch, type Submission } from "./search";
import css from "./public.module.css";

export function Member({
    target,
    albumTitle,
    intent,
}: {
    target?: string;
    albumTitle?: string;
    intent?: AlbumIntent;
}) {
    const { data } = useHydratedSession();
    const preview = useContext(VisitorPreview);
    const path = memberPath(usePathname());
    const destination = target ?? path;
    const links = authReturn(
        new URLSearchParams(
            destination.startsWith("/profile/")
                ? { profile: destination.slice(9) }
                : { next: destination, ...(intent ? { action: intent } : {}) },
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
                JSON.stringify({ target: links.destination, title }),
            );
        } catch {
            // The validated return path also works without storage.
        }
    }
    if (!target)
        return data?.user && !preview ? (
            <ActionLink tone="primary" href="/">
                My feed →
            </ActionLink>
        ) : (
            <>
                <Link href={links.login} onClick={rememberAlbum}>
                    Sign in
                </Link>
                <ActionLink
                    tone="primary"
                    href={links.signup}
                    onClick={rememberAlbum}
                >
                    Join free
                </ActionLink>
            </>
        );
    if (intent === "rate")
        return (
            <Link
                className={css.rateLink}
                href={data?.user && !preview ? links.destination : links.login}
                onClick={rememberAlbum}
            >
                {data?.user && !preview ? "Rate album" : "Sign in to rate"}
            </Link>
        );
    if (intent)
        return (
            <ActionLink
                className={css.cta}
                tone={intent === "review" ? "primary" : "secondary"}
                href={data?.user && !preview ? links.destination : links.login}
                onClick={rememberAlbum}
            >
                {intent === "review" ? (
                    <>
                        <Icon name="edit" size={17} /> Write a review
                    </>
                ) : (
                    "Log a listen"
                )}
            </ActionLink>
        );
    const action = target.startsWith("/profile/")
        ? "follow"
        : target.startsWith("/albums/")
          ? "rate or review"
          : target.startsWith("/tracks/")
            ? "rate this track"
            : "favorite this artist";
    return (
        <ActionLink
            className={css.cta}
            tone="primary"
            href={data?.user && !preview ? target : links.login}
            onClick={rememberAlbum}
        >
            {data?.user && !preview
                ? "Open in my account →"
                : "Sign in to " + action}
        </ActionLink>
    );
}

const SignedIn = createContext(false);
const VisitorPreview = createContext(false);
export function Catalogue({
    children,
    guestLinks,
}: {
    children: React.ReactNode;
    guestLinks: React.ReactNode;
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
    const search = useRef<Submission | null>(null);
    useLayoutEffect(() => {
        search.current = null;
    }, [pathname, params]);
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
                    <GuestHeader pending={pending}>
                        <Member />
                    </GuestHeader>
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
                    <PendingSearch.Provider value={search}>
                        {children}
                    </PendingSearch.Provider>
                </div>
                <SiteFooter>{!member && guestLinks}</SiteFooter>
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

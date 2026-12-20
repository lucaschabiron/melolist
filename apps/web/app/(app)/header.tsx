"use client";
import { authReturn } from "../(auth)/return-path";
import css from "./header.module.css";
import { Icon } from "../_ui/icons";

import { ThemeShortcut } from "../appearance";
import { BrandLogo } from "../brand-logo";
import dynamic from "next/dynamic";
import { apiBaseUrl } from "../../lib/config";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { signOut, useHydratedSession } from "../lib/auth-client";
import { Avatar } from "./_components/primitives";
import { SearchOverlay } from "./search-overlay";

const RequestList = dynamic(() =>
    import("./profile/[handle]/connections").then((m) => m.Connections),
);

const NAV_LINKS = [
    { label: "Home", href: "/" },
    { label: "Discover", href: "/discover" },
    { label: "Library", href: "/library" },
    { label: "Rankings", href: "/rankings" },
];

type SessionUser = {
    id: string;
    name: string;
    image?: string | null;
    username?: string | null;
};

function ProfileMenu({
    user,
    onSignOut,
}: {
    user: SessionUser;
    onSignOut: () => void | Promise<void>;
}) {
    const [open, setOpen] = useState(false);
    const [requests, setRequests] = useState(0);
    const [inbox, setInbox] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        let latest = 0;
        async function refresh() {
            const seq = ++latest;
            try {
                const r = await fetch(
                    new URL("users/me/follow-requests/count", apiBaseUrl),
                    {
                        credentials: "include",
                        cache: "no-store",
                        signal: controller.signal,
                    },
                );
                if (!r.ok) return;
                const { count } = await r.json();
                if (!controller.signal.aborted && seq === latest)
                    setRequests(count);
            } catch {
                /* The inbox is also available on the profile. */
            }
        }
        void refresh();
        window.addEventListener("focus", refresh);
        window.addEventListener("melolist:requests", refresh);
        return () => {
            controller.abort();
            window.removeEventListener("focus", refresh);
            window.removeEventListener("melolist:requests", refresh);
        };
    }, [user.id, open]);
    const containerRef = useRef<HTMLDivElement>(null);
    const publicHandle = user.username ?? user.name;

    useEffect(() => {
        if (!open) return;
        const onDocClick = (event: MouseEvent) => {
            if (
                containerRef.current &&
                !containerRef.current.contains(event.target as Node)
            ) {
                setOpen(false);
            }
        };
        const onKey = (event: globalThis.KeyboardEvent) => {
            if (event.key === "Escape") {
                setOpen(false);
                containerRef.current?.querySelector("button")?.focus();
            }
        };
        document.addEventListener("mousedown", onDocClick);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onDocClick);
            document.removeEventListener("keydown", onKey);
        };
    }, [open]);

    const profileHref = user.username
        ? `/profile/${user.username}`
        : "/settings";

    return (
        <div
            className="relative"
            ref={containerRef}
            onBlur={(event) => {
                if (
                    event.relatedTarget &&
                    !event.currentTarget.contains(event.relatedTarget)
                )
                    setOpen(false);
            }}
            onKeyDown={(event) => {
                if (
                    !open ||
                    !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
                )
                    return;
                const items = Array.from(
                    event.currentTarget.querySelectorAll<HTMLElement>(
                        "[data-options] :is(button,a)",
                    ),
                );
                if (!items.length) return;
                event.preventDefault();
                const i = items.indexOf(event.target as HTMLElement);
                const next =
                    event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? items.length - 1
                          : event.key === "ArrowUp"
                            ? i <= 0
                                ? items.length - 1
                                : i - 1
                            : (i + 1) % items.length;
                items[next]?.focus();
            }}
        >
            <button
                type="button"
                aria-label="Open profile menu"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                className="flex size-11 items-center justify-center rounded-full border-[0.5px] border-(--hairline) bg-transparent transition-colors duration-120 hover:border-ink/30"
            >
                <Avatar
                    imageUrl={user.image ?? null}
                    name={publicHandle}
                    seed={user.id}
                    size={30}
                />
            </button>

            {requests > 0 && (
                <span
                    aria-label="Pending follow requests"
                    className="absolute top-0 right-0 pointer-events-none rounded-full border-2 border-canvas bg-action size-3"
                />
            )}
            {inbox && user.username && (
                <RequestList
                    type="requests"
                    handle={user.username}
                    close={() => setInbox(false)}
                />
            )}
            {open && (
                <div
                    data-options
                    className="absolute right-0 z-50 mt-2 min-w-50 rounded-md border-[0.5px] border-(--hairline) bg-surface p-1.5 shadow-[0_16px_42px_rgba(0,0,0,0.3)]"
                >
                    <div className="px-3 py-2 border-b-[0.5px] border-(--hairline) mb-1">
                        <div className="truncate text-caption font-medium text-ink">
                            {publicHandle}
                        </div>
                    </div>
                    {requests > 0 && user.username && (
                        <button
                            type="button"
                            className="w-full flex items-center justify-between gap-2 rounded-sm px-3 py-2 min-h-11 text-body text-action hover:bg-ink/5 cursor-pointer"
                            onClick={() => {
                                setOpen(false);
                                setInbox(true);
                            }}
                        >
                            Follow requests <b>{requests}</b>
                        </button>
                    )}
                    <MenuItem
                        href={profileHref}
                        icon="user"
                        label="Profile"
                        onSelect={() => setOpen(false)}
                    />
                    <MenuItem
                        href="/settings"
                        icon="settings"
                        label="Settings"
                        onSelect={() => setOpen(false)}
                    />
                    <ThemeShortcut />
                    <button
                        type="button"
                        onClick={() => {
                            setOpen(false);
                            void onSignOut();
                        }}
                        className="mt-0.5 flex w-full items-center gap-2.5 rounded-sm px-3 py-2 min-h-11 text-body font-medium text-muted transition-colors duration-120 hover:bg-ink/4 hover:text-ink"
                    >
                        <Icon name="logout" size={14} stroke={1.5} />
                        <span>Log out</span>
                    </button>
                </div>
            )}
        </div>
    );
}

function MenuItem({
    href,
    icon,
    label,
    onSelect,
}: {
    href: string;
    icon: "user" | "settings";
    label: string;
    onSelect: () => void;
}) {
    return (
        <Link
            href={href}
            onClick={onSelect}
            className="flex items-center gap-2.5 rounded-sm px-3 py-2 min-h-11 text-body font-medium text-muted no-underline transition-colors duration-120 hover:bg-ink/4 hover:text-ink"
        >
            <Icon name={icon} size={14} stroke={1.5} />
            <span>{label}</span>
        </Link>
    );
}

export function Header() {
    const router = useRouter();
    const pathname = usePathname();
    const { data: session, isPending } = useHydratedSession();

    const handleSignOut = async () => {
        await signOut();
        router.replace("/login");
    };

    const links = NAV_LINKS.map((link) => {
        const active =
            link.href === "/"
                ? pathname === "/"
                : pathname.startsWith(link.href) ||
                  (link.href === "/discover" &&
                      /^\/(charts|community|guides|new-releases|artist|album|track|listener|review)(?:\/|$)/.test(
                          pathname,
                      ));
        return (
            <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                data-label={link.label}
            >
                <span>{link.label}</span>
            </Link>
        );
    });

    return (
        <header className={css.header}>
            <div className={"ui-frame " + css.row}>
                <Link href="/" aria-label="MeloList home" className={css.brand}>
                    <BrandLogo width={130} className="w-28 md:w-[130px]" />
                </Link>
                <nav aria-label="Main" className={css.links}>
                    {links}
                </nav>
                <div className={css.account}>
                    <SearchOverlay handle={session?.user.username} />
                    {isPending ? (
                        <span className="size-11" aria-hidden="true" />
                    ) : session?.user ? (
                        <ProfileMenu
                            user={session.user as SessionUser}
                            onSignOut={handleSignOut}
                        />
                    ) : (
                        <Link
                            className="ui-button text-caption"
                            data-tone="quiet"
                            href={
                                authReturn(
                                    new URLSearchParams(
                                        pathname.startsWith("/profile/")
                                            ? { profile: pathname.slice(9) }
                                            : { next: pathname },
                                    ),
                                ).login
                            }
                        >
                            Sign in
                        </Link>
                    )}
                </div>
            </div>
        </header>
    );
}

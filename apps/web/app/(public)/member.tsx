"use client";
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

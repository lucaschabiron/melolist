"use client";
import { usePathname } from "next/navigation";
import Link from "next/link";
import css from "../../public.module.css";

export default function MissingPage() {
    const path = usePathname();
    const handle = path.match(
        /^\/(?:profile|listener)\/([a-z0-9._]{2,30})$/i,
    )?.[1];
    return (
        <main className={css.main}>
            <div className={"index-band " + css.hero}>
                <div className={css.heroText}>
                    <h1 className="index-title">
                        Page <em>unavailable</em>
                    </h1>
                    {handle && (
                        <p>
                            This profile may be private. Sign in to check your
                            access or request to follow.
                        </p>
                    )}
                    {handle ? (
                        <Link
                            className={css.cta}
                            href={
                                "/login?profile=" + encodeURIComponent(handle)
                            }
                        >
                            Sign in
                        </Link>
                    ) : (
                        <Link className={css.cta} href="/discover">
                            Discover music →
                        </Link>
                    )}
                </div>
            </div>
        </main>
    );
}

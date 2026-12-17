import type { Metadata } from "next";

import { BrandLogo } from "../brand-logo";
import Link from "next/link";
import { RecordShelf } from "./record-shelf";
import css from "./welcome.module.css";

// Anonymous requests to / are rewritten here. Do not cache that URL over a signed-in feed.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "MeloList — Your life in albums",
    description:
        "Keep a listening diary, rate and review albums, and discover music through the people you follow.",
    alternates: { canonical: "https://melolist.com/" },
};

function Join() {
    return (
        <Link href="/signup" className={css.cta}>
            Start your library{" "}
            <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
            >
                <path d="M3 12h17M13 5l7 7-7 7" />
            </svg>
        </Link>
    );
}

export default function Welcome() {
    return (
        <div className={css.page} id="top">
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify({
                        "@context": "https://schema.org",
                        "@type": "WebSite",
                        name: "MeloList",
                        url: "https://melolist.com/",
                        description: metadata.description,
                    }),
                }}
            />
            <header className={css.top}>
                <BrandLogo width={143} />
                <nav aria-label="Main">
                    <Link href="/discover">Discover</Link>
                    <Link href="/login">Sign in</Link>
                    <Link href="/signup" className={css.join}>
                        Join for free
                    </Link>
                </nav>
            </header>
            <main>
                <RecordShelf>
                    <div className={css.copy}>
                        <h1>
                            Your life
                            <br />
                            in <em>albums.</em>
                        </h1>
                        <p>
                            Keep a listening diary, rate and review albums, and
                            discover music through friends.
                        </p>
                        <Join />
                    </div>
                </RecordShelf>
                <nav aria-label="Explore MeloList" className={css.explore}>
                    <Link href="/discover">Browse music →</Link>
                    <Link href="/charts">Top albums →</Link>
                    <Link href="/new-releases">New releases →</Link>
                    <Link href="/community">Reviews & lists →</Link>
                    <Link href="/guides">Listening guides →</Link>
                </nav>
                <section className={css.end}>
                    <h2>
                        What did you <em>play today?</em>
                    </h2>
                    <Join />
                </section>
            </main>
            <footer className={css.footer}>
                <a href="#top" aria-label="Back to top">
                    <BrandLogo width={143} />
                </a>
                <nav aria-label="Footer">
                    <Link href="/login">Sign in</Link>
                    <Link href="/signup">Create account</Link>
                </nav>
            </footer>
        </div>
    );
}

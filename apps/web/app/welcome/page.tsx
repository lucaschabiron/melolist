import { Main } from "../_ui/page";
import type { Metadata } from "next";

import { BrandLogo } from "../brand-logo";
import Link from "next/link";
import { EntryLink, FeaturedSelection, RecordShelf } from "./record-shelf";
import css from "./welcome.module.css";

// Anonymous requests to / are rewritten here. Do not cache that URL over a signed-in feed.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "MeloList — Your life in albums",
    description:
        "Keep a listening diary, rate and review albums, organize your record collection and discover music through friends on MeloList.",
    // A rotating album cover is not representative of the whole site.
    // Keep this directive off catalog pages and preserve social sharing cards.
    robots: { googleBot: { "max-image-preview": "none" } },
    alternates: { canonical: "https://melolist.com/" },
};

function Join() {
    return (
        <EntryLink start="signup" className={css.cta} primary>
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
        </EntryLink>
    );
}

export default function Welcome() {
    return (
        <FeaturedSelection>
            <div className={css.page} id="top">
                <script
                    type="application/ld+json"
                    dangerouslySetInnerHTML={{
                        __html: JSON.stringify({
                            "@context": "https://schema.org",
                            "@type": "WebSite",
                            name: "MeloList",
                            alternateName: "Melo List",
                            publisher: {
                                "@type": "Organization",
                                name: "MeloList",
                                url: "https://melolist.com/",
                                logo: "https://melolist.com/favicon.png",
                            },
                            url: "https://melolist.com/",
                            description: metadata.description,
                        }),
                    }}
                />
                <header className={css.top}>
                    <BrandLogo width={143} />
                    <nav aria-label="Main">
                        <Link href="/discover">Discover</Link>
                        <EntryLink start="login">Sign in</EntryLink>
                        <EntryLink start="signup" className={css.join}>
                            Join free
                        </EntryLink>
                    </nav>
                </header>
                <Main>
                    <RecordShelf>
                        <Join />
                    </RecordShelf>
                    <div data-nosnippet>
                        <nav
                            aria-label="Explore MeloList"
                            className={css.explore}
                        >
                            <Link href="/discover">Browse music →</Link>
                            <Link href="/charts">Charts →</Link>
                            <Link href="/new-releases">New releases →</Link>
                            <Link href="/guides">Listening guides →</Link>
                        </nav>
                    </div>
                    <section className={css.end}>
                        <h2>
                            What did you <em>play today?</em>
                        </h2>
                        <Join />
                    </section>
                </Main>
                <footer className={css.footer}>
                    <a href="#top" aria-label="Back to top">
                        <BrandLogo width={143} />
                    </a>
                    <nav aria-label="Footer">
                        <EntryLink start="login">Sign in</EntryLink>
                        <EntryLink start="signup">Create account</EntryLink>
                    </nav>
                </footer>
            </div>
        </FeaturedSelection>
    );
}

import type { Metadata } from "next";
import localFont from "next/font/local";
import Image from "next/image";
import Link from "next/link";
import { RecordShelf } from "./record-shelf";
import css from "./welcome.module.css";

const serif = localFont({
    src: "../fonts/InstrumentSerif-Italic.ttf",
    style: "italic",
    weight: "400",
    variable: "--display-serif",
});

// Anonymous requests to / are rewritten here. Do not cache that URL over a signed-in feed.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "MeloList — Your life in albums",
    description:
        "Keep a listening diary, rate and review albums, and discover music through the people you follow.",
    alternates: { canonical: "https://melolist.com/" },
};

function Logo() {
    return (
        <Image
            src="/logo-lockup.svg"
            width={143}
            height={29}
            alt="MeloList"
            priority
        />
    );
}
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
        <div className={css.page + " " + serif.variable} id="top">
            <header className={css.top}>
                <Logo />
                <nav aria-label="Main">
                    <a href="#how-it-works">How it works</a>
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
                <section className={css.end}>
                    <h2>
                        What did you <em>play today?</em>
                    </h2>
                    <Join />
                </section>
            </main>
            <footer className={css.footer}>
                <a href="#top" aria-label="Back to top">
                    <Logo />
                </a>
                <nav aria-label="Footer">
                    <Link href="/login">Sign in</Link>
                    <Link href="/signup">Create account</Link>
                </nav>
            </footer>
        </div>
    );
}

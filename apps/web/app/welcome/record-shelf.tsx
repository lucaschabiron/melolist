"use client";
import { ActionLink } from "../_ui/controls";

import Image from "next/image";
import {
    createContext,
    useContext,
    useRef,
    useState,
    type ReactNode,
} from "react";
import css from "./welcome.module.css";

import Link from "next/link";
import { records, featuredPath } from "./featured";
type Album = (typeof records)[number];
const Selection = createContext<{
    index: number | null;
    select: (index: number) => void;
}>({ index: null, select: () => {} });

export function FeaturedSelection({ children }: { children: ReactNode }) {
    const [index, select] = useState<number | null>(null);
    return (
        <Selection.Provider value={{ index, select }}>
            {children}
        </Selection.Provider>
    );
}

export function EntryLink({
    start,
    className,
    children,
    primary,
    showAlbum,
}: {
    start: "login" | "signup";
    className?: string;
    children: ReactNode;
    primary?: boolean;
    showAlbum?: boolean;
}) {
    const { index } = useContext(Selection);
    const album = index === null ? null : records[index];
    const href = album ? featuredPath(album, start) : "/" + start;
    if (!primary)
        return (
            <Link
                data-entry={start}
                className={className}
                href={href}
                prefetch={false}
            >
                {children}
            </Link>
        );
    return (
        <ActionLink
            data-entry={start}
            tone="primary"
            className={className}
            prefetch={false}
            href={href}
        >
            {showAlbum &&
                (album ? "Start with " + album.title : "Start your library")}
            {children}
        </ActionLink>
    );
}

function Cover({ album, large = false }: { album: Album; large?: boolean }) {
    return (
        <Image
            src={"/records/" + album.slug + ".webp"}
            alt=""
            width={500}
            height={500}
            unoptimized
            priority={large}
            draggable={false}
        />
    );
}
function Arrow({ back = false }: { back?: boolean }) {
    return (
        <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.7"
            fill="none"
            aria-hidden="true"
        >
            <path d={back ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
        </svg>
    );
}

const features = [
    [
        "Keep a listening diary",
        "Log a first listen or your hundredth. Add a rating, write a review and revisit what you thought years later.",
    ],
    [
        "Organize your collection",
        "Save albums for later and keep track of the records, CDs and tapes on your shelves.",
    ],
    [
        "Share your taste",
        "Pick four albums for your profile. Follow friends and compare the albums you’ve both rated.",
    ],
] as const;

function Preview({ selection }: { selection: number }) {
    const [active, setActive] = useState(0);
    const album = records[selection]!;
    const picks = [0, 3, 5, 7].map(
        (n) => records[(selection + n) % records.length]!,
    );
    return (
        <section
            className={css.guide}
            id="how-it-works"
            aria-label="How it works"
        >
            <div className={css.steps}>
                <h2>How it works</h2>
                {features.map(([heading, body], index) => (
                    <div key={heading}>
                        <button
                            onClick={() => setActive(index)}
                            aria-expanded={active === index}
                            aria-controls={"feature-" + index}
                        >
                            <span>0{index + 1}</span>
                            {heading}
                            <svg
                                aria-hidden="true"
                                width="18"
                                height="18"
                                viewBox="0 0 18 18"
                                stroke="currentColor"
                                strokeWidth="1.5"
                            >
                                <path d="M2 9h14" />
                                {active !== index && <path d="M9 2v14" />}
                            </svg>
                        </button>
                        <p id={"feature-" + index} hidden={active !== index}>
                            {body}
                        </p>
                    </div>
                ))}
            </div>
            <div
                className={css.preview}
                aria-label="Example library"
                data-nosnippet
            >
                <div className={css.sample} key={active}>
                    <div className={css.sampleTitle}>
                        <strong>
                            {["Diary", "Collection", "Pinned albums"][active]}
                        </strong>
                        <span>Preview</span>
                    </div>
                    {active === 0 ? (
                        <>
                            <div className={css.review}>
                                <Cover album={album} />
                                <div>
                                    <h3>{album.title}</h3>
                                    <p>
                                        {album.artist} · {album.year}
                                    </p>
                                    <b>★ 9.0</b>
                                </div>
                            </div>
                            <p>
                                “I put it on for one song and ended up listening
                                to the whole thing twice.”
                            </p>
                        </>
                    ) : active === 1 ? (
                        <>
                            {picks.slice(0, 3).map((a, i) => (
                                <div className={css.row} key={a.slug}>
                                    <Cover album={a} />
                                    <div>
                                        <h3>{a.title}</h3>
                                        <p>{a.artist}</p>
                                    </div>
                                    <span>{["Vinyl", "CD", "Vinyl"][i]}</span>
                                </div>
                            ))}
                        </>
                    ) : (
                        <div className={css.picks}>
                            {picks.map((a) => (
                                <div key={a.slug}>
                                    <Cover album={a} />
                                    <h3>{a.title}</h3>
                                    <p>{a.artist}</p>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}

export function RecordShelf({ children }: { children: ReactNode }) {
    const { index, select: setSelection } = useContext(Selection);
    const selection = index ?? 0;
    const swipe = useRef<{ x: number; y: number } | null>(null);
    const rail = useRef<HTMLDivElement>(null);
    const album = records[selection]!;
    function select(n: number) {
        const index = (n + records.length) % records.length;
        setSelection(index);
        const shelf = rail.current;
        const item = shelf?.children[index];
        if (shelf && item) {
            const bounds = item.getBoundingClientRect();
            const box = shelf.getBoundingClientRect();
            if (bounds.left < box.left || bounds.right > box.right)
                shelf.scrollTo({
                    left:
                        shelf.scrollLeft +
                        bounds.left -
                        box.left -
                        (box.width - bounds.width) / 2,
                    behavior: window.matchMedia(
                        "(prefers-reduced-motion: reduce)",
                    ).matches
                        ? "instant"
                        : "smooth",
                });
        }
    }
    return (
        <>
            <section className={css.showcase} aria-label="Discover MeloList">
                <div className={css.hero}>
                    <div className={css.copy}>
                        <h1>
                            Your life
                            <br />
                            in <em>albums.</em>
                        </h1>
                        <p>
                            Keep a listening diary. See how your favorite
                            records change over time.
                        </p>
                        <div className={css.startActions}>
                            {children}
                            <Link
                                prefetch={false}
                                aria-label={
                                    "Explore this album → " +
                                    album.title +
                                    " by " +
                                    album.artist
                                }
                                href={featuredPath(album)}
                            >
                                Explore this album →
                            </Link>
                        </div>
                    </div>

                    <div className={css.player} data-nosnippet>
                        <div
                            className={css.stage}
                            aria-hidden="true"
                            onTouchStart={(event) => {
                                const point = event.touches[0];
                                swipe.current =
                                    point && event.touches.length === 1
                                        ? { x: point.clientX, y: point.clientY }
                                        : null;
                            }}
                            onTouchEnd={(event) => {
                                const start = swipe.current;
                                swipe.current = null;
                                const point = event.changedTouches[0];
                                if (!point || !start || event.touches.length)
                                    return;
                                const dx = point.clientX - start.x;
                                if (
                                    Math.abs(dx) > 44 &&
                                    Math.abs(dx) >
                                        Math.abs(point.clientY - start.y) * 1.5
                                )
                                    select(selection + (dx < 0 ? 1 : -1));
                            }}
                        >
                            <div className={css.disc}>
                                <div className={css.label} />
                            </div>
                            <div key={album.slug} className={css.sleeve}>
                                <Cover album={album} large />
                            </div>
                        </div>
                        <div className={css.caption}>
                            <button
                                onClick={() => select(selection - 1)}
                                aria-label="Previous album"
                            >
                                <Arrow back />
                            </button>
                            <div aria-live="polite" aria-atomic="true">
                                <strong>{album.title}</strong>
                                <span>{album.artist}</span>
                            </div>
                            <button
                                onClick={() => select(selection + 1)}
                                aria-label="Next album"
                            >
                                <Arrow />
                            </button>
                        </div>
                    </div>
                </div>
                <div
                    ref={rail}
                    className={css.shelf}
                    role="group"
                    aria-label="Choose a featured album"
                >
                    {records.map((a, i) => (
                        <button
                            key={a.slug}
                            title={a.title + " · " + a.artist}
                            aria-label={a.title + " by " + a.artist}
                            aria-pressed={i === selection}
                            onClick={() => select(i)}
                        >
                            <Cover album={a} />
                        </button>
                    ))}
                </div>
            </section>
            <Preview selection={selection} />
        </>
    );
}

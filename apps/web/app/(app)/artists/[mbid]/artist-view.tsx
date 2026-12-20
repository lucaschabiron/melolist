"use client";
import { Main } from "../../../_ui/page";
import { Icon, StatusGlyph } from "../../../_ui/icons";
import { Listen } from "../../../streaming/listen";
import { responsiveArt } from "../../../lib/artwork";
import { catalogKey } from "../../catalog-key";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiBaseUrl } from "../../../../lib/config";
import { request } from "../../albums/[mbid]/album-client";

import {
    type Artist,
    type Catalog,
    type Release,
    categories,
    categoryOf,
    isMainAlbum,
    cover,
    normalize,
    sortDiscography,
} from "./artist-data";
import styles from "./artist.module.css";

function useCatalog(
    mbid: string,
    initialArtist: Artist | null,
    initialReleases: Release[] | null,
) {
    const [artist, setArtist] = useState(initialArtist);
    const [releases, setReleases] = useState(initialReleases);
    const [retry, setRetry] = useState(0);
    const [expired, setExpired] = useState(false);
    const needArtist = !artist || (!!artist.musicbrainzId && !artist.profile);
    const needReleases = !releases;
    useEffect(() => {
        if (!needArtist && !needReleases) return;
        const controller = new AbortController();
        let timer: number,
            round = 0;
        async function read(suffix: string): Promise<Catalog> {
            try {
                const r = await fetch(
                    `${apiBaseUrl}catalog/artists/${mbid}${suffix}`,
                    {
                        credentials: "include",
                        cache: "no-store",
                        signal: AbortSignal.any([
                            controller.signal,
                            AbortSignal.timeout(6000),
                        ]),
                    },
                );
                if (r.ok) return await r.json();
            } catch {
                /* Temporary failures are retried below. */
            }
            return {};
        }
        async function refresh() {
            const [a, d] = await Promise.all([
                needArtist ? read("") : null,
                needReleases ? read("/release-groups") : null,
            ]);
            if (controller.signal.aborted) return;
            if (a?.artist) setArtist(a.artist);
            if (d?.releaseGroups) setReleases(d.releaseGroups);
            if (++round < 9)
                timer = window.setTimeout(
                    refresh,
                    Math.min(4500, 1200 + round * 400),
                );
            else setExpired(true);
        }
        timer = window.setTimeout(refresh, retry ? 0 : 1300);
        return () => {
            controller.abort();
            window.clearTimeout(timer);
        };
    }, [mbid, needArtist, needReleases, retry]);
    return {
        artist,
        releases,
        expired,
        reload: () => {
            setExpired(false);
            setRetry((v) => v + 1);
        },
    };
}

function Glyph({
    name,
}: {
    name: "grid" | "list" | "share" | "sort" | "star";
}) {
    return (
        <svg
            aria-hidden="true"
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            {name === "grid"
                ? [4, 14].flatMap((x) =>
                      [4, 14].map((y) => (
                          <rect
                              x={x}
                              y={y}
                              key={x + ":" + y}
                              width="6"
                              height="6"
                              rx="1"
                          />
                      )),
                  )
                : null}
            {name === "list" ? (
                <path d="M4 5h1m4 0h12M4 12h1m4 0h12M4 19h1m4 0h12" />
            ) : null}
            {name === "share" ? (
                <path d="M12 15V3m-5 5 5-5 5 5M5 11H3v9h18v-9h-2" />
            ) : null}
            {name === "sort" ? <path d="M8 20V4L4 8m12-4v16l4-4" /> : null}
            {name === "star" ? (
                <path
                    fill="currentColor"
                    d="m12 2.8 2.8 6 6.6.7-4.9 4.7 1.3 6.6-5.8-3.3-5.8 3.3 1.3-6.6-4.9-4.7 6.6-.7Z"
                />
            ) : null}
        </svg>
    );
}

function countryName(code: string | null) {
    if (!code || ["XW", "XE", "XU"].includes(code) || !/^[A-Z]{2}$/.test(code))
        return null;
    return new Intl.DisplayNames("en", { type: "region", fallback: "none" }).of(
        code,
    );
}
function Picture({
    src,
    className,
    alt = "",
    lazy = false,
    onFail,
}: {
    src: string;
    alt?: string;
    className?: string;
    lazy?: boolean;
    onFail?: () => void;
}) {
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            className={className}
            data-artwork=""
            decoding="async"
            fetchPriority={lazy ? "auto" : className ? "high" : "low"}
            {...(lazy || className
                ? responsiveArt(
                      src,
                      lazy ? "auto, 180px" : "(max-width:690px) 55vw, 380px",
                  )
                : {})}
            src={src}
            alt={alt}
            loading={lazy ? "lazy" : "eager"}
            onError={onFail}
            ref={(image) => {
                if (image?.complete && !image.naturalWidth) onFail?.();
            }}
        />
    );
}

function Sleeve({ release }: { release: Release }) {
    const [failed, setFailed] = useState<string | null>(null);
    const src = cover(release);
    const fallback = !release.musicbrainzId
        ? ""
        : `https://coverartarchive.org/release-group/${release.musicbrainzId}/front-500`;
    const url = failed === src ? fallback : src;
    return (
        <span className={styles.sleeve} aria-hidden="true">
            <span className={styles.record} />
            {url && failed !== fallback && (
                <Picture src={url} lazy onFail={() => setFailed(url)} />
            )}
        </span>
    );
}

function Credit({ artist }: { artist: Artist }) {
    const photo = artist.profile?.photo;
    if (!photo) return null;
    if (photo.deezerId)
        return (
            <a
                className={styles.credit}
                target="_blank"
                rel="noreferrer"
                href={"https://www.deezer.com/artist/" + photo.deezerId}
            >
                Photo · Deezer <Icon name="external" size={12} />
            </a>
        );
    return (
        <a
            className={styles.credit}
            target="_blank"
            rel="noreferrer"
            href={`https://commons.wikimedia.org/wiki/File:${encodeURIComponent(photo.file)}`}
        >
            {["Photo", photo.author, photo.license || "Wikimedia Commons"]
                .filter(Boolean)
                .join(" · ")}{" "}
            <Icon name="external" size={12} />
        </a>
    );
}

function About({ artist }: { artist: Artist }) {
    const profile = artist.profile;
    return (
        <>
            <h2 id="about-title">About {artist.name}</h2>
            {artist.bio && <p>{artist.bio}</p>}
            {profile?.article && (
                <div className={styles.sources}>
                    <a href={profile.article} target="_blank" rel="noreferrer">
                        Wikipedia contributors{" "}
                        <Icon name="external" size={12} />
                    </a>
                    <a
                        href="https://creativecommons.org/licenses/by-sa/4.0/"
                        target="_blank"
                        rel="noreferrer"
                    >
                        CC BY-SA 4.0
                    </a>
                </div>
            )}
            {profile?.connections.length ? (
                <>
                    <h3>{profile.type === "Person" ? "Groups" : "Members"}</h3>
                    <div className={styles.people}>
                        {profile.connections.map((c) => (
                            <Link
                                key={c.mbid}
                                prefetch={false}
                                href={`/artists/${c.mbid}`}
                            >
                                {c.name}
                                {c.former ? " (former)" : ""}
                                <Icon name="chev-right" size={14} />
                            </Link>
                        ))}
                    </div>
                </>
            ) : null}
            <div className={styles.sources}>
                {artist.musicbrainzId && (
                    <a
                        href={`https://musicbrainz.org/artist/${artist.musicbrainzId}`}
                        target="_blank"
                        rel="noreferrer"
                    >
                        MusicBrainz <Icon name="external" size={12} />
                    </a>
                )}
                <Credit artist={artist} />
            </div>
        </>
    );
}

function FavoriteArtist({ id }: { id: string }) {
    const url = "users/me/artist/" + id;
    const [data, setData] = useState<{
        favorite: boolean;
        average: number | null;
        rated: number;
    } | null>(null);
    const [busy, setBusy] = useState(false),
        [error, setError] = useState(false);
    useEffect(() => {
        const ctl = new AbortController();
        void request<NonNullable<typeof data>>(
            url,
            "GET",
            undefined,
            ctl.signal,
        )
            .then(setData)
            .catch((e) => {
                if (!ctl.signal.aborted && !String(e).includes("401"))
                    setError(true);
            });
        return () => ctl.abort();
    }, [url]);
    async function toggle() {
        if (!data || busy) return;
        setBusy(true);
        setError(false);
        try {
            await request(url, "PUT", { favorite: !data.favorite });
            setData({ ...data, favorite: !data.favorite });
        } catch {
            setError(true);
        } finally {
            setBusy(false);
        }
    }
    return (
        <>
            {data && (
                <button
                    disabled={busy}
                    onClick={toggle}
                    title={
                        data.favorite
                            ? "Remove from favorite artists"
                            : "Add to favorite artists"
                    }
                    aria-label="Favorite artist"
                    aria-pressed={data.favorite}
                >
                    <StatusGlyph
                        kind="loved"
                        filled={data.favorite}
                        size={18}
                    />
                </button>
            )}
            {data && data.average !== null && (
                <span
                    className={styles.myAverage}
                    title="Your average album rating"
                >
                    <Glyph name="star" />
                    {data.average.toFixed(1)} · {data.rated}{" "}
                    {data.rated === 1 ? "album" : "albums"}
                </span>
            )}
            {error && <span role="alert">Favorites unavailable</span>}
        </>
    );
}
function Hero({ artist, releases }: { artist: Artist; releases: Release[] }) {
    const profile = artist.profile;
    const [failed, setFailed] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [showFull, setShowFull] = useState(false);
    const [sharing, setSharing] = useState(false);
    const info = useRef<HTMLDialogElement>(null);
    const full = useRef<HTMLDialogElement>(null);
    const image = artist.imageUrl !== failed ? artist.imageUrl : null;
    const group = profile?.type === "Group";
    const years =
        artist.foundedYear && (group || profile?.type === "Person")
            ? artist.dissolvedYear
                ? `${artist.foundedYear} – ${artist.dissolvedYear}`
                : `${group ? "Formed" : "Born"} ${artist.foundedYear}`
            : null;
    const meta = [countryName(artist.country), years].filter(Boolean);
    const suggestions = useMemo(
        () =>
            sortDiscography(releases.filter(isMainAlbum), "editions").slice(
                0,
                3,
            ),
        [releases],
    );
    useEffect(() => {
        if (!copied) return;
        const timer = window.setTimeout(() => setCopied(false), 2200);
        return () => window.clearTimeout(timer);
    }, [copied]);
    async function share() {
        try {
            await navigator.clipboard.writeText(window.location.href);
            setCopied(true);
        } catch {
            setSharing(true);
        }
    }
    return (
        <section
            className={styles.hero + " index-band"}
            aria-label="Artist profile"
        >
            {image ? (
                <button
                    type="button"
                    className={styles.portrait}
                    onClick={() => {
                        setShowFull(true);
                        full.current?.showModal();
                    }}
                    aria-label={`View full photo of ${artist.name}`}
                >
                    <Picture
                        src={image}
                        alt={artist.name}
                        className={styles.photo}
                        onFail={() => setFailed(image)}
                    />
                </button>
            ) : (
                <div className={styles.artStack} aria-hidden="true">
                    <div className={styles.vinyl} />
                    {suggestions.map((r) => (
                        <Sleeve key={catalogKey(r)} release={r} />
                    ))}
                </div>
            )}
            <div className={styles.identity}>
                <div className={styles.eyebrow}>
                    {group
                        ? "Band"
                        : profile?.type === "Person"
                          ? "Solo artist"
                          : profile?.type || "Artist"}
                    {meta.length > 0 && <span>{meta.join("  ·  ")}</span>}
                </div>
                <h1
                    className={
                        artist.name.length > 26
                            ? styles.long
                            : artist.name.length > 14
                              ? styles.medium
                              : ""
                    }
                >
                    {artist.name}
                </h1>
                {profile?.genres.length ? (
                    <div className={styles.genres}>
                        {profile.genres.slice(0, 3).map((genre) => (
                            <span key={genre}>{genre}</span>
                        ))}
                    </div>
                ) : artist.disambiguation ? (
                    <p className={styles.description}>
                        {artist.disambiguation}
                    </p>
                ) : null}
                <div className={styles.actions}>
                    <button
                        onClick={() => info.current?.showModal()}
                        aria-haspopup="dialog"
                    >
                        About <Icon name="chev-right" size={15} />
                    </button>
                    <Listen
                        kind="artist"
                        id={catalogKey(artist)}
                        title={artist.name}
                    />
                    <button
                        onClick={share}
                        aria-label="Copy artist link"
                        title="Copy artist link"
                    >
                        {copied ? (
                            <Icon name="check" size={16} />
                        ) : (
                            <Glyph name="share" />
                        )}
                    </button>
                    <FavoriteArtist
                        key={catalogKey(artist)}
                        id={catalogKey(artist)}
                    />
                    <span role="status">{copied ? "Link copied" : ""}</span>
                </div>
                {sharing && (
                    <input
                        className={styles.url}
                        aria-label="Artist link"
                        readOnly
                        value={window.location.href}
                        onFocus={(e) => e.target.select()}
                    />
                )}
            </div>
            <dialog
                ref={info}
                className={styles.dialog}
                aria-labelledby="about-title"
                onClick={(e) => {
                    if (e.target === e.currentTarget) info.current?.close();
                }}
            >
                <div>
                    <button
                        className={styles.close}
                        aria-label="Close"
                        onClick={() => info.current?.close()}
                    >
                        <Icon name="x" />
                    </button>
                    <About artist={artist} />
                </div>
            </dialog>
            {image && (
                <dialog
                    ref={full}
                    className={styles.full}
                    aria-label={artist.name}
                    onClick={(e) => {
                        if (e.target === e.currentTarget) full.current?.close();
                    }}
                >
                    <button
                        className={styles.close}
                        aria-label="Close photo"
                        onClick={() => full.current?.close()}
                    >
                        <Icon name="x" />
                    </button>
                    {showFull && <Picture src={image} alt={artist.name} />}
                    <Credit artist={artist} />
                </dialog>
            )}
        </section>
    );
}

const batch = 24;
function Discography({ items }: { items: Release[] }) {
    const [choice, choose] = useState("");
    const [order, setOrder] = useState("oldest");
    const [grid, setGrid] = useState(true);
    const [query, setQuery] = useState("");
    const [count, setCount] = useState(batch);
    const [library, setLibrary] = useState(false);
    const saved = items.filter((r) => r.libraryStatus);
    const rated = saved.flatMap((r) =>
        r.myRating == null ? [] : [r.myRating],
    );
    const counts = useMemo(() => {
        const totals: Record<string, number> = {
            all: items.length,
            album: items.filter(isMainAlbum).length,
        };
        for (const item of items) {
            const key = categoryOf(item);
            if (key !== "album") totals[key] = (totals[key] ?? 0) + 1;
        }
        return totals;
    }, [items]);
    const defaultTab = counts.album ? "album" : "all";
    const tab = choice || defaultTab;
    const filtered = useMemo(() => {
        const text = normalize(query);
        return sortDiscography(
            items.filter(
                (r) =>
                    (tab === "all" ||
                        (tab === "album"
                            ? isMainAlbum(r)
                            : tab === categoryOf(r))) &&
                    (!library || r.libraryStatus) &&
                    (!text || normalize(r.title).includes(text)),
            ),
            order,
        );
    }, [items, tab, query, order, library]);
    function select(key: string) {
        choose(key);
        setCount(batch);
    }
    function clear() {
        select("");
        setLibrary(false);
        setQuery("");
    }
    return (
        <section className={styles.discography}>
            <div className={styles.heading}>
                <h2>Discography</h2>
                {saved.length > 0 && (
                    <button
                        aria-pressed={library}
                        className={styles.library}
                        onClick={() => {
                            setLibrary(!library);
                            select(library ? "" : "all");
                        }}
                    >
                        <Icon name="check" size={14} />
                        {saved.length} in library{" "}
                    </button>
                )}
                {items.length > 0 && (
                    <div className={styles.tools}>
                        <label className={styles.search}>
                            <Icon name="search" size={16} />
                            <input
                                aria-label="Find a release"
                                type="search"
                                value={query}
                                onChange={(e) => {
                                    setQuery(e.target.value);
                                    select(
                                        e.target.value.trim() || library
                                            ? "all"
                                            : "",
                                    );
                                }}
                                placeholder="Find a release"
                            />
                        </label>
                        <label className={styles.order}>
                            <Glyph name="sort" />
                            <select
                                aria-label="Sort releases"
                                value={order}
                                onChange={(e) => {
                                    setOrder(e.target.value);
                                    setCount(batch);
                                }}
                            >
                                {items.some((r) => (r.editions ?? 0) > 1) && (
                                    <option value="editions">
                                        Most editions
                                    </option>
                                )}
                                <option value="newest">Newest first</option>
                                <option value="oldest">Oldest first</option>
                                <option value="title">Title A–Z</option>
                                {rated.length > 0 && (
                                    <option value="rating">Your rating</option>
                                )}
                            </select>
                            <Icon name="chev-down" size={13} />
                        </label>
                        <div className={styles.switcher}>
                            <button
                                aria-pressed={grid}
                                aria-label="Grid view"
                                onClick={() => setGrid(true)}
                            >
                                <Glyph name="grid" />
                            </button>
                            <button
                                aria-pressed={!grid}
                                aria-label="List view"
                                onClick={() => setGrid(false)}
                            >
                                <Glyph name="list" />
                            </button>
                        </div>
                    </div>
                )}
            </div>
            {items.length > 0 && (
                <>
                    <label className={styles.typesMenu}>
                        Release type
                        <select
                            value={tab}
                            onChange={(e) => select(e.target.value)}
                        >
                            {Object.entries({
                                ...categories,
                                all: "All releases",
                            })
                                .filter(([id]) => counts[id])
                                .map(([id, label]) => (
                                    <option key={id} value={id}>
                                        {label} ({counts[id]})
                                    </option>
                                ))}
                        </select>
                    </label>
                    <nav aria-label="Release types" className={styles.tabs}>
                        {Object.entries({ ...categories, all: "All releases" })
                            .filter(([id]) => counts[id])
                            .map(([id, label]) => (
                                <button
                                    key={id}
                                    onClick={() => select(id)}
                                    aria-pressed={tab === id}
                                >
                                    {label}
                                    <span>{counts[id]}</span>
                                </button>
                            ))}
                    </nav>
                </>
            )}
            {filtered.length > 0 ? (
                <div className={grid ? styles.grid : styles.list}>
                    {filtered.slice(0, count).map((r) => (
                        <Link
                            key={catalogKey(r)}
                            prefetch={false}
                            href={`/albums/${catalogKey(r)}`}
                            className={styles.release}
                        >
                            <Sleeve release={r} />
                            <div className={styles.caption}>
                                <h3 title={r.title}>{r.title}</h3>
                                <div className={styles.details}>
                                    {[
                                        r.firstReleaseDate?.slice(0, 4),
                                        r.secondaryTypes?.join(", ") ||
                                            (r.releaseType === "ep"
                                                ? "EP"
                                                : r.releaseType),
                                        r.credit,
                                    ]
                                        .filter(Boolean)
                                        .join(" · ")}
                                </div>
                            </div>
                            {r.libraryStatus && (
                                <span
                                    className={styles.rating}
                                    title={`In your library · ${r.libraryStatus}`}
                                >
                                    {r.myRating != null ? (
                                        <>
                                            <Glyph name="star" />
                                            {r.myRating.toFixed(1)}
                                        </>
                                    ) : (
                                        <Icon name="check" size={15} />
                                    )}
                                </span>
                            )}
                        </Link>
                    ))}
                </div>
            ) : (
                <div className={styles.empty}>
                    {items.length ? (
                        <>
                            <p>No releases match these filters.</p>
                            <button onClick={clear}>Clear filters</button>
                        </>
                    ) : (
                        "No releases listed for this artist yet."
                    )}
                </div>
            )}
            {filtered.length > count && (
                <button
                    className={styles.more}
                    onClick={() => setCount(count + batch)}
                >
                    Show more <span>{filtered.length - count} remaining</span>
                    <Icon name="chev-down" size={14} />
                </button>
            )}
        </section>
    );
}
export default function ArtistView({
    mbid,
    initialArtist,
    initialReleases,
}: {
    mbid: string;
    initialArtist: Artist | null;
    initialReleases: Release[] | null;
}) {
    const { artist, releases, expired, reload } = useCatalog(
        mbid,
        initialArtist,
        initialReleases,
    );
    return (
        <Main className={styles.page}>
            {artist ? (
                <Hero artist={artist} releases={releases ?? []} />
            ) : (
                !expired && (
                    <div className={styles.loading} role="status">
                        Loading artist…
                    </div>
                )
            )}
            {releases ? (
                <Discography items={releases} />
            ) : (
                !expired && (
                    <div className={styles.empty} role="status">
                        Loading discography…
                    </div>
                )
            )}
            {expired && (!artist || !releases) && (
                <div className={styles.empty} role="alert">
                    Couldn’t load the {artist ? "discography" : "artist"}.{" "}
                    <button onClick={reload}>Try again</button>
                </div>
            )}
        </Main>
    );
}

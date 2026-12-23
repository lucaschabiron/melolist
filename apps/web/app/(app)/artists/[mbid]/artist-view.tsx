"use client";
import { MusicHeader, ViewSwitch } from "../../../_ui/music";
import { Modal } from "../../../_ui/dialog";
import { RetryNotice, Button } from "../../../_ui/controls";
import { Main, PageNotice } from "../../../_ui/page";
import { Icon, Glyph, StatusGlyph } from "../../../_ui/icons";
import { Listen } from "../../../streaming/listen";
import { ArtworkImage, CoverArt } from "../../../_ui/artwork";
import { responsiveArt } from "../../../lib/artwork";
import { catalogKey } from "../../catalog-key";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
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

function countryName(code: string | null) {
    if (!code || ["XW", "XE", "XU"].includes(code) || !/^[A-Z]{2}$/.test(code))
        return null;
    return new Intl.DisplayNames("en", { type: "region", fallback: "none" }).of(
        code,
    );
}
function Sleeve({
    release,
    artistName,
}: {
    release: Release;
    artistName?: string;
}) {
    return (
        <span className={styles.sleeve} aria-hidden="true">
            <CoverArt
                seed={catalogKey(release)}
                src={cover(release)}
                fallbackSrc={
                    release.musicbrainzId
                        ? "https://coverartarchive.org/release-group/" +
                          release.musicbrainzId +
                          "/front-500"
                        : undefined
                }
                title={artistName ?? release.title}
                alt=""
                sizes="auto, 180px"
            />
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
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        setError(false);
        const ctl = new AbortController();
        void request<NonNullable<typeof data>>(
            url,
            "GET",
            undefined,
            ctl.signal,
        )
            .then((result) => {
                if (!ctl.signal.aborted) setData(result);
            })
            .catch((e) => {
                if (!ctl.signal.aborted && !String(e).includes("401"))
                    setError(true);
            });
        return () => ctl.abort();
    }, [url, retry]);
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
                <Button
                    tone="secondary"
                    disabled={busy}
                    onClick={toggle}
                    title={
                        data.favorite
                            ? "Remove from favorite artists"
                            : "Add to favorite artists"
                    }
                    className="ui-square"
                    aria-label="Favorite artist"
                    aria-pressed={data.favorite}
                >
                    <StatusGlyph
                        kind="loved"
                        filled={data.favorite}
                        size={18}
                    />
                </Button>
            )}
            {data && data.average !== null && (
                <span
                    className={styles.myAverage}
                    title="Your average album rating"
                >
                    <Glyph name="star" filled />
                    {data.average.toFixed(1)} · {data.rated}{" "}
                    {data.rated === 1 ? "album" : "albums"}
                </span>
            )}
            {error && !data && (
                <RetryNotice onRetry={() => setRetry((value) => value + 1)}>
                    Favorites unavailable
                </RetryNotice>
            )}
            {error && data && <span role="alert">Favorites unavailable</span>}
        </>
    );
}
function Hero({ artist, releases }: { artist: Artist; releases: Release[] }) {
    const profile = artist.profile;
    const [failed, setFailed] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [showFull, setShowFull] = useState(false);
    const [sharing, setSharing] = useState(false);
    const [showAbout, setShowAbout] = useState(false);
    const hasBio = !!(
        artist.bio?.trim() ||
        profile?.connections.length ||
        profile?.article ||
        profile?.photo
    );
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
        <MusicHeader className={styles.hero} aria-label="Artist profile">
            {image ? (
                <button
                    type="button"
                    className={styles.portrait}
                    onClick={() => {
                        setShowFull(true);
                    }}
                    aria-label={`View full photo of ${artist.name}`}
                >
                    <ArtworkImage
                        {...responsiveArt(
                            image,
                            "(max-width:690px) 55vw, 380px",
                        )}
                        size={1280}
                        fetchPriority="high"
                        data-artwork="portrait"
                        src={image}
                        alt={artist.name}
                        className={styles.photo}
                        onFailure={() => setFailed(image)}
                    />
                </button>
            ) : (
                <div className={styles.artStack} aria-hidden="true">
                    {suggestions.length ? (
                        <div className={"ui-vinyl " + styles.vinyl} />
                    ) : (
                        <CoverArt
                            seed={artist.name}
                            title={artist.name}
                            portrait
                            src={null}
                            alt=""
                            className={styles.initial}
                        />
                    )}
                    {suggestions.map((r) => (
                        <Sleeve
                            key={catalogKey(r)}
                            release={r}
                            artistName={artist.name}
                        />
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
                    {hasBio ? (
                        <Button
                            aria-haspopup="dialog"
                            onClick={() => setShowAbout(true)}
                        >
                            About <Icon name="chev-right" size={15} />
                        </Button>
                    ) : (
                        artist.musicbrainzId && (
                            <a
                                className="ui-button"
                                href={
                                    "https://musicbrainz.org/artist/" +
                                    artist.musicbrainzId
                                }
                                target="_blank"
                                rel="noreferrer"
                            >
                                MusicBrainz <Icon name="external" size={14} />
                            </a>
                        )
                    )}
                    <Listen
                        kind="artist"
                        id={catalogKey(artist)}
                        title={artist.name}
                    />
                    <Button
                        tone="secondary"
                        onClick={share}
                        className="ui-square"
                        aria-label="Copy artist link"
                        title="Copy artist link"
                    >
                        {copied ? (
                            <Icon name="check" size={16} />
                        ) : (
                            <Glyph name="share" />
                        )}
                    </Button>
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
            {showAbout && (
                <Modal
                    label={"About " + artist.name}
                    close={() => setShowAbout(false)}
                >
                    <div className={styles.bio}>
                        <About artist={artist} />
                    </div>
                </Modal>
            )}
            {image && showFull && (
                <Modal
                    wide
                    label={artist.name}
                    close={() => setShowFull(false)}
                >
                    <div className={styles.full}>
                        <ArtworkImage
                            src={image}
                            size={1280}
                            data-artwork="portrait"
                            alt={artist.name}
                        />
                        <Credit artist={artist} />
                    </div>
                </Modal>
            )}
        </MusicHeader>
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
                                name="release"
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
                        <ViewSwitch
                            list={!grid}
                            onChange={(list) => setGrid(!list)}
                        />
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
                    <nav
                        aria-label="Release types"
                        className={"ui-tabs " + styles.tabs}
                    >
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
                                            <Glyph name="star" filled />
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
                            <Button
                                tone="secondary"
                                className="ui-more"
                                onClick={clear}
                            >
                                Clear filters
                            </Button>
                        </>
                    ) : (
                        "No releases listed for this artist yet."
                    )}
                </div>
            )}
            {filtered.length > count && (
                <Button
                    tone="secondary"
                    className="ui-more"
                    onClick={() => setCount(count + batch)}
                >
                    Show more{" "}
                    <span className="text-muted text-caption">
                        {filtered.length - count} remaining
                    </span>
                    <Icon name="chev-down" size={14} />
                </Button>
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
    if (expired && !artist)
        return (
            <PageNotice
                title="Artist unavailable"
                actions={<Button onClick={reload}>Try again</Button>}
            >
                We couldn’t load this artist. Try again or find another artist.
            </PageNotice>
        );
    return (
        <Main className={"ui-frame " + styles.page}>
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
            {expired && !releases && (
                <RetryNotice onRetry={reload}>
                    Couldn’t load the discography.
                </RetryNotice>
            )}
        </Main>
    );
}

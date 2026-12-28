import { MusicPreview, PreviewTracklist } from "../../../streaming/preview";
import { AlbumSequence } from "../../../_ui/album-sequence";
import { EmptySearch } from "../../../analytics";
import { LinkDropdown } from "../../../_ui/link-dropdown";
import { MusicHeader, TrackHeader } from "../../../_ui/music";
import { Main, PageNotice } from "../../../_ui/page";
import { ActionLink } from "../../../_ui/controls";
import { duration } from "../../../lib/duration";
import { Search } from "../../search";
import { searchCategories } from "../../../_ui/music-search";
import { displayDate } from "../../../lib/display-date";
import { CoverArt } from "../../../_ui/artwork";
import { ratingSummary } from "../../../../lib/ratings";
import { Listen } from "../../../streaming/listen";
import { authReturn } from "../../../(auth)/return-path";
import { featuredMatch } from "../../../welcome/featured";
import { CatalogLink as Link } from "../../member";
import { Browse } from "../../directory";
import { parseDirectory, directoryPath } from "../../../../lib/directory";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import type { Metadata } from "next";
import { discoverResults } from "../../discover-results";
import { TrackMatches } from "../../../(app)/_components/track-matches";

import {
    absolute,
    albumURL,
    memberURL,
    reviewURL,
    readPage,
    readPublic,
    describe,
    chartMethod,
    url,
    guides,
    genreURL,
    decades,
    type Album,
    type Artist,
    type Review,
    type Data,
} from "../../../../lib/public-music";
import { Member } from "../../member";
import { graph } from "../../structure";
import css from "../../public.module.css";

export const dynamic = "force-dynamic";
type Props = {
    params: Promise<{ section: string; segments?: string[] }>;
    searchParams: Promise<{
        q?: string;
        type?: string;
        albums?: string;
        releases?: string;
        preview?: string;
        track?: string;
        featured?: string;
        start?: string;
    }>;
};
async function load(props: Props) {
    const { section, segments = [] } = await props.params;
    const raw = segments[0] ?? "";
    if (section === "discover" && segments.length) {
        const index = parseDirectory(segments);
        if (!index) return null;
        if (segments[1] === "1") permanentRedirect(directoryPath(index.kind));
        const directory = await readPublic(
            "browse/" + index.kind + "?page=" + index.page,
        );
        if (!directory) return null;
        const data: Data = { directory };
        return { section, key: "", raw, data, ...describe(section, "", data) };
    }
    let key = raw;
    if (["listener", "album", "artist", "track", "review"].includes(section)) {
        if (segments.length !== 1) return null;
        key = (raw.split("~").pop() ?? "").toLowerCase();
        if (section === "listener" && !/^[a-z0-9._]{2,30}$/.test(key))
            return null;
        if (
            section !== "listener" &&
            !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(key)
        )
            return null;
    } else if (section === "charts") {
        if (
            segments.length &&
            (segments.length !== 2 ||
                !["genre", "year", "decade"].includes(raw))
        )
            return null;
        key = segments.join("/");
        // Catch-all params can retain path escapes in the server render.
        if (raw === "genre" && /%[0-9a-f]{2}/i.test(key)) {
            try {
                key = decodeURIComponent(key);
            } catch {
                return null;
            }
        }
        if (key.length > 150) return null;
    } else if (section === "guides") {
        if (segments.length > 1) return null;
    } else {
        if (segments.length) return null;
        const q = (await props.searchParams).q;
        if (
            section === "discover" &&
            typeof q === "string" &&
            q.trim().length >= 2
        )
            key = q.trim().slice(0, 100);
    }
    const { releases, albums } =
        section === "artist" ? await props.searchParams : {};
    for (const value of [albums, releases]) {
        if (
            value !== undefined &&
            (typeof value !== "string" ||
                !/^(?:[1-9]\d{0,4}|100000)$/.test(value))
        )
            return null;
    }
    const trackId =
        section === "track" ? (await props.searchParams).track : undefined;
    const occurrence =
        typeof trackId === "string" &&
        /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(trackId)
            ? trackId
            : undefined;
    const data = await readPage(
        section,
        key,
        Number(releases ?? 0),
        Number(albums ?? 1),
        occurrence,
    );
    const preview =
        section === "listener" && (await props.searchParams).preview === "1";
    if (!data && preview) {
        const hidden: Data = {};
        return {
            section,
            key,
            raw,
            data: hidden,
            ...describe(section, key, hidden),
            title: "Profile unavailable",
            indexable: false,
        };
    }
    if (!data) return null;
    if (section === "discover" && data.albums && !data.suggestion) {
        const { featured, start } = await props.searchParams;
        if (typeof featured === "string") {
            const match = featuredMatch(data.albums, featured, key);
            if (match && (start === "signup" || start === "login")) {
                const next = "/albums/" + match.id;
                redirect(authReturn(new URLSearchParams({ next }))[start]);
            }
            if (match) redirect(albumURL(match));
        }
    }
    const meta = describe(section, key, data);
    if (albums || releases || preview) meta.indexable = false;
    return { section, key, data, raw, ...meta };
}
export async function generateMetadata(props: Props): Promise<Metadata> {
    const page = await load(props);
    if (!page)
        return {
            title: "Page unavailable · MeloList",
            robots: { index: false },
        };
    const { title, description, path, picture, indexable, data } = page;
    return {
        title: title + (data.artist ? " discography" : "") + " · MeloList",
        description,
        alternates: { canonical: absolute(path) },
        robots: { index: indexable, follow: true },
        openGraph: {
            title,
            description,
            url: absolute(path),
            siteName: "MeloList",
            images: picture ? [picture] : ["/opengraph-image.png"],
        },
        twitter: {
            card: "summary_large_image",
            title,
            description,
            images: picture ? [picture] : ["/opengraph-image.png"],
        },
    };
}

const year = (a: Album) => a.date?.slice(0, 4);
const thumb = (s?: string | null) =>
    s?.replace(
        /(coverartarchive\.org\/release-group\/[a-f0-9-]+\/front)$/i,
        "$1-500",
    );
function Art({
    item,
    priority = false,
    small = false,
}: {
    item: Album;
    priority?: boolean;
    small?: boolean;
}) {
    return (
        <CoverArt
            priority={priority}
            alt={priority ? undefined : ""}
            sizes={small ? "58px" : undefined}
            src={thumb(item.image)}
            title={item.title}
            seed={item.id}
            className={css.art}
        />
    );
}
const releaseDate = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
});
function Albums({
    id,
    title,
    items = [],
    ranked = false,
    recent = false,
    viewAll,
}: {
    id?: string;
    title: string;
    items?: Album[];
    ranked?: boolean;
    recent?: boolean;
    viewAll?: string;
}) {
    if (!items.length) return null;
    const Shelf = ranked ? "ol" : "ul";
    return (
        <section id={id}>
            {viewAll ? (
                <div className={css.range}>
                    <h2>{title}</h2>
                    <Link
                        href={viewAll}
                        aria-label={"View all " + title.toLowerCase()}
                    >
                        <b>View all →</b>
                    </Link>
                </div>
            ) : (
                <h2>{title}</h2>
            )}
            {ranked && <div className={css.column}>Average</div>}
            <Shelf className={ranked ? css.chart : css.grid}>
                {items.map((a) => (
                    <li key={a.id}>
                        <Link href={albumURL(a)} prefetch={false}>
                            {ranked && (
                                <span className={css.rank}>
                                    {String(a.rank).padStart(2, "0")}
                                </span>
                            )}
                            <Art item={a} small={ranked} />
                            <div>
                                <strong>{a.title}</strong>
                                <small>
                                    {recent
                                        ? a.artist
                                        : [a.artist, year(a)]
                                              .filter(Boolean)
                                              .join(" · ")}
                                </small>
                                {recent && a.date && (
                                    <small>
                                        <time dateTime={a.date}>
                                            {releaseDate.format(
                                                new Date(a.date),
                                            )}
                                        </time>
                                    </small>
                                )}
                            </div>
                            {ranked && (
                                <div>
                                    <b>{Number(a.rating).toFixed(1)}</b>
                                    <small>
                                        {a.votes}{" "}
                                        {a.votes === 1 ? "rating" : "ratings"}
                                    </small>
                                </div>
                            )}
                        </Link>
                    </li>
                ))}
            </Shelf>
        </section>
    );
}
function Artists({ items = [] }: { items?: Artist[] }) {
    if (!items.length) return null;
    return (
        <section>
            <h2>Artists</h2>
            <div className={css.artists}>
                {items.map((a) => (
                    <Link
                        key={a.id}
                        href={url("artist", a.id, a.name)}
                        prefetch={false}
                    >
                        <CoverArt
                            sizes="58px"
                            src={a.image}
                            seed={a.id}
                            title={a.name}
                            className={css.art}
                            portrait
                            alt=""
                        />
                        <div>
                            <strong>{a.name}</strong>
                            <small>{a.detail || a.country}</small>
                        </div>
                    </Link>
                ))}
            </div>
        </section>
    );
}
function Reviews({
    items = [],
    heading = "Listener reviews",
}: {
    items?: Review[];
    heading?: string | null;
}) {
    if (!items.length) return null;
    return (
        <section>
            {heading && <h2>{heading}</h2>}
            <div className={css.reviews}>
                {items.map((r) => (
                    <article key={r.reviewId}>
                        <Link href={albumURL(r)} className={css.credit}>
                            <Art item={r} small />
                            <div>
                                <strong>{r.title}</strong>
                                <small>{r.artist}</small>
                            </div>
                            <b>{r.rating}/10</b>
                        </Link>
                        <Link href={reviewURL(r)} className={css.quote}>
                            {r.body}
                        </Link>
                        <small>
                            <Link href={memberURL(r.handle)}>@{r.handle}</Link>{" "}
                            ·{" "}
                            <time dateTime={r.posted}>
                                {displayDate(r.posted)}
                            </time>{" "}
                            · <Link href={reviewURL(r)}>Read review →</Link>
                        </small>
                    </article>
                ))}
            </div>
        </section>
    );
}
function Filters({ data, keyName }: { data: Data; keyName: string }) {
    const years = data.years ?? [];
    return (
        <nav className={css.filters} aria-label="Album chart filters">
            <Link
                href="/charts"
                aria-current={keyName === "/charts" ? "page" : undefined}
            >
                All time
            </Link>
            {(
                [
                    [
                        "Year",
                        years.map((y) => [String(y), "/charts/year/" + y]),
                    ],
                    [
                        "Decade",
                        decades(years).map((y) => [
                            y + "s",
                            "/charts/decade/" + y,
                        ]),
                    ],
                    ["Genre", (data.genres ?? []).map((g) => [g, genreURL(g)])],
                ] as const
            ).map(
                ([label, links]) =>
                    links.length > 0 && (
                        <LinkDropdown
                            key={label}
                            name="chart-filter"
                            summary={label}
                        >
                            {links.map(([name, href]) => (
                                <Link
                                    aria-current={
                                        href === keyName ? "page" : undefined
                                    }
                                    prefetch={false}
                                    key={href}
                                    href={href!}
                                >
                                    {name}
                                </Link>
                            ))}
                        </LinkDropdown>
                    ),
            )}
        </nav>
    );
}
function Results({
    data,
    query,
    filter,
}: {
    data: Data;
    query: string;
    filter?: string;
}) {
    const active =
        searchCategories.find((c) => c.filter === filter)?.filter ?? "all";
    const all = active === "all";
    const {
        list: hits,
        listeners,
        groups,
        hasResults,
    } = discoverResults(data, query, active);
    const list = hits.map((hit) => {
        if (hit.kind === "artist") {
            const a = hit.item;
            return {
                type: "artist",
                id: a.id,
                title: a.name,
                subtitle: [
                    "Artist",
                    a.matchedAlias
                        ? "Matched " + a.matchedAlias
                        : a.detail || a.country,
                ]
                    .filter(Boolean)
                    .join(" · "),
                image: a.image,
                href: url("artist", a.id, a.name),
            };
        }
        if (hit.kind === "album") {
            const a = hit.item;
            return {
                type: "album",
                id: a.id,
                title: a.title,
                subtitle: [
                    a.kind === "ep"
                        ? "EP"
                        : a.kind.slice(0, 1).toUpperCase() + a.kind.slice(1),
                    a.artist,
                    year(a),
                ]
                    .filter(Boolean)
                    .join(" · "),
                image: thumb(a.image),
                href: albumURL(a),
            };
        }
        const t = hit.item;
        return {
            type: "song",
            id: t.id,
            title: t.title,
            subtitle: ["Track", t.artist, t.album].join(" · "),
            image: thumb(t.image),
            href: url("track", t.id, t.title),
        };
    });
    const empty = !list.length && !listeners.length;
    const leadMusic = all && listeners.length === 0;
    return (
        <>
            <Search key={query + ":" + active} query={query} filter={active} />
            {empty && <EmptySearch key={query + ":" + active} />}
            <p className="sr-only" role="status" aria-atomic="true">
                {list.length + listeners.length}{" "}
                {list.length + listeners.length === 1 ? "result" : "results"}{" "}
                for {query}
            </p>
            {data.suggestion && list.length > 0 && (
                <p className={css.suggestion}>
                    Showing results for{" "}
                    <Link
                        href={
                            "/discover?q=" +
                            encodeURIComponent(data.suggestion) +
                            (all ? "" : "&type=" + active)
                        }
                    >
                        {data.suggestion}
                    </Link>
                </p>
            )}
            {empty && (
                <section className={css.emptySearch}>
                    {all || !hasResults ? (
                        <>
                            <h2>No results found</h2>
                            <p>Check the spelling or try fewer words.</p>
                            <Link href="/discover">Browse Discover →</Link>
                        </>
                    ) : (
                        <>
                            <h2>
                                No{" "}
                                {searchCategories
                                    .find((c) => c.filter === active)
                                    ?.label.toLowerCase()}{" "}
                                found
                            </h2>
                            <Link
                                href={
                                    "/discover?q=" + encodeURIComponent(query)
                                }
                            >
                                See all results →
                            </Link>
                        </>
                    )}
                </section>
            )}
            {active === "albums" ? (
                <Albums
                    items={data.albums ?? []}
                    title={`${data.albums?.length ?? 0} ${data.albums?.length === 1 ? "album" : "albums"} for “${query}”`}
                />
            ) : (
                <ol
                    aria-label={
                        searchCategories.find((c) => c.filter === active)?.label
                    }
                    className={css.hits}
                >
                    {listeners.map(({ handle }, i) => (
                        <li key={handle}>
                            <Link
                                href={memberURL(handle)}
                                className={
                                    all && i === 0 ? "ui-top-result" : undefined
                                }
                            >
                                <div>
                                    {all && i === 0 && (
                                        <small className={css.firstHit}>
                                            Top result
                                        </small>
                                    )}
                                    <strong>@{handle}</strong>
                                    <small>Listener</small>
                                </div>
                                <span aria-hidden>›</span>
                            </Link>
                        </li>
                    ))}
                    {list.map((r, i) => (
                        <li key={r.type + r.id}>
                            <Link
                                prefetch={false}
                                href={r.href}
                                className={
                                    leadMusic && i === 0
                                        ? "ui-top-result"
                                        : undefined
                                }
                            >
                                <CoverArt
                                    priority={i < 3}
                                    sizes={
                                        leadMusic && i === 0 ? "84px" : "54px"
                                    }
                                    src={r.image}
                                    seed={r.id}
                                    title={r.title}
                                    className={css.art}
                                    alt=""
                                    portrait={r.type === "artist"}
                                />
                                <div>
                                    {leadMusic && i === 0 && (
                                        <small className={css.firstHit}>
                                            Top result
                                        </small>
                                    )}
                                    <strong>{r.title}</strong>
                                    <small>{r.subtitle}</small>
                                </div>
                                <span aria-hidden>›</span>
                            </Link>
                            {all && r.type === "album" && (
                                <TrackMatches
                                    tracks={groups.get(r.id)}
                                    query={data.suggestion ?? query}
                                />
                            )}
                        </li>
                    ))}
                </ol>
            )}
        </>
    );
}
export default async function Page(props: Props) {
    const page = await load(props);
    if (!page) notFound();
    const { section, key, raw, data, title, description, path } = page;
    const {
        album,
        artist,
        profile,
        track,
        albums = [],
        reviews,
        tracks,
        review,
    } = data;
    const mainPage = data.mainPage ?? 1;
    const otherPage = data.otherPage ?? 0;
    function pageUrl(main: number, other: number) {
        const params = new URLSearchParams();
        if (main > 1) params.set("albums", String(main));
        if (other > 0) params.set("releases", String(other));
        return path + (params.size ? "?" + params.toString() : "");
    }
    if (
        ["artist", "track", "album", "review"].includes(section) &&
        path !== "/" + section + "/" + raw &&
        (raw.includes("~") || review)
    ) {
        if (review) redirect(path);
        const current = track?.sequence?.find((t) => t.current);
        if (current && current.trackId === (await props.searchParams).track)
            permanentRedirect(path + "?track=" + current.trackId);
        permanentRedirect(artist ? pageUrl(mainPage, otherPage) : path);
    }
    const guide =
        section === "guides" ? guides.find((g) => g.slug === key) : undefined;
    if (section === "listener" && !profile)
        return (
            <PageNotice title="Profile unavailable">
                This profile is not visible to public visitors.
            </PageNotice>
        );
    const release = album ?? review ?? (track ? albums[0] : undefined);
    const target = album
        ? "/albums/" + album.id
        : artist
          ? "/artists/" + artist.id
          : profile
            ? "/profile/" + profile.handle
            : track
              ? "/tracks/" + track.id
              : undefined;
    if (section === "discover" && key)
        return (
            <Main className={css.main}>
                <Results
                    query={key}
                    data={data}
                    filter={(await props.searchParams).type}
                />
            </Main>
        );
    const heading = album?.title ?? track?.title ?? title;
    const identity = !!(artist || release);
    const Intro = identity ? MusicHeader : "header";
    const isChart = section === "charts";
    const ranked = isChart && albums[0]?.rank != null;
    return (
        <Main className={css.main}>
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: graph(data, path, title, description),
                }}
            />
            {section !== "discover" && !identity && !profile && (
                <Link className="ui-back" href="/discover">
                    ← Discover
                </Link>
            )}
            {section === "discover" ? (
                <Search
                    query={key}
                    filter={
                        data.directory
                            ? data.directory.kind === "track"
                                ? "songs"
                                : data.directory.kind + "s"
                            : "all"
                    }
                />
            ) : track && release ? (
                <TrackHeader
                    artwork={<Art item={release} priority />}
                    title={track.title}
                    meta={
                        <>
                            <Link href={directoryPath("track")}>Track</Link>
                            {year(release) && " · " + year(release)}
                            {track.ms != null && " · " + duration(track.ms)}
                        </>
                    }
                    artist={
                        <Link
                            href={url(
                                "artist",
                                release.artistId,
                                release.artist,
                            )}
                        >
                            {release.artist}
                        </Link>
                    }
                    album={
                        <Link href={albumURL(release)}>
                            On {release.title} →
                        </Link>
                    }
                >
                    {track.scores && (
                        <p className="basis-full text-body font-medium">
                            {ratingSummary(
                                track.scores.average,
                                track.scores.count,
                            ) ?? "No public ratings yet"}
                        </p>
                    )}
                    <Member target={"/tracks/" + track.id} />
                    <Listen
                        kind="track"
                        id={track.id}
                        title={track.title}
                        artist={release.artist}
                    />
                </TrackHeader>
            ) : (
                <Intro
                    className={
                        identity ? css.hero + " " + css.identity : css.hero
                    }
                >
                    <div className={css.heroText}>
                        {(guide || identity) && (
                            <span className={css.kicker}>
                                {guide ? (
                                    <Link href="/guides">Listening guides</Link>
                                ) : release ? (
                                    <>
                                        <Link
                                            prefetch={false}
                                            href={directoryPath("album")}
                                        >
                                            {release.kind
                                                .charAt(0)
                                                .toUpperCase() +
                                                release.kind.slice(1)}
                                        </Link>
                                        {" · "}
                                        {year(release) ?? "MeloList"}
                                        {album && !!tracks?.length && (
                                            <>
                                                {" "}
                                                · {tracks.length}{" "}
                                                {tracks.length === 1
                                                    ? "track"
                                                    : "tracks"}
                                                {tracks.every(
                                                    (t) => t.ms != null,
                                                ) &&
                                                    " · " +
                                                        duration(
                                                            tracks.reduce(
                                                                (total, t) =>
                                                                    total +
                                                                    t.ms!,
                                                                0,
                                                            ),
                                                        )}
                                            </>
                                        )}
                                    </>
                                ) : artist ? (
                                    <Link
                                        prefetch={false}
                                        href={directoryPath("artist")}
                                    >
                                        Artist
                                    </Link>
                                ) : null}
                            </span>
                        )}
                        <h1 className="index-title">
                            {isChart ? "Community charts" : heading}
                        </h1>
                        {release && (
                            <Link
                                className="ui-artist-credit"
                                href={url(
                                    "artist",
                                    release.artistId,
                                    release.artist,
                                )}
                            >
                                {release.artist}
                            </Link>
                        )}
                        {album && target && (
                            <p className={css.albumRating}>
                                {ratingSummary(album.rating, album.votes)}
                                <Member
                                    target={target}
                                    albumTitle={album.title}
                                    intent="rate"
                                />
                            </p>
                        )}
                        {album?.genres?.length ? (
                            <p>{album.genres.join(" · ")}</p>
                        ) : null}
                        {artist && (
                            <p>
                                {[
                                    artist.detail,
                                    artist.country,
                                    artist.year,
                                    ...(artist.genres ?? []),
                                ]
                                    .filter(Boolean)
                                    .join(" · ")}
                            </p>
                        )}
                        {profile && <p>{profile.bio}</p>}
                        {isChart ? (
                            <>
                                <p>{heading}</p>
                                <details className={css.method}>
                                    <summary>How the charts work</summary>
                                    <p>{ranked ? chartMethod : description}</p>
                                </details>
                            </>
                        ) : (
                            !artist &&
                            !release &&
                            !profile &&
                            !data.directory && (
                                <p>{guide?.intro ?? description}</p>
                            )
                        )}
                        {target && (
                            <div
                                className={css.heroActions}
                                data-album={album ? true : undefined}
                            >
                                {album ? (
                                    <>
                                        <Member
                                            target={target}
                                            albumTitle={album.title}
                                            intent="review"
                                        />
                                        <Member
                                            target={target}
                                            albumTitle={album.title}
                                            intent="listen"
                                        />
                                    </>
                                ) : (
                                    <Member target={target} />
                                )}
                                {artist ? (
                                    <Listen
                                        kind="artist"
                                        id={artist.id}
                                        title={artist.name}
                                    />
                                ) : album ? (
                                    <Listen
                                        kind="album"
                                        id={album.id}
                                        title={album.title}
                                        artist={album.artist}
                                    />
                                ) : track ? (
                                    <Listen
                                        kind="track"
                                        id={track.id}
                                        title={track.title}
                                        artist={release?.artist}
                                    />
                                ) : null}
                            </div>
                        )}
                    </div>
                    {release ? (
                        <Art item={release} priority />
                    ) : artist ? (
                        <CoverArt
                            priority
                            src={artist.image}
                            portrait
                            title={artist.name}
                            seed={artist.id}
                            className={css.art}
                        />
                    ) : null}
                </Intro>
            )}
            {section === "discover" &&
                (data.directory ? (
                    <Browse directory={data.directory} />
                ) : (
                    <>
                        <Albums
                            title="New releases"
                            items={data.recent}
                            recent
                            viewAll="/new-releases"
                        />
                        {!data.recent?.length && (
                            <Link className={css.line} href="/new-releases">
                                New releases →
                            </Link>
                        )}
                        <Albums
                            items={albums.slice(0, 6)}
                            title={
                                albums[0]?.rank
                                    ? "Community charts"
                                    : "Listener picks"
                            }
                            viewAll={albums[0]?.rank ? "/charts" : undefined}
                        />
                        {(!albums.length || !albums[0]?.rank) && (
                            <Link href="/charts" className={css.line}>
                                Community charts →
                            </Link>
                        )}
                        <Reviews items={reviews} heading="Latest reviews" />
                        <Link className={css.line} href="/community">
                            <b>All listener reviews →</b>
                        </Link>
                        <Browse />
                    </>
                ))}
            {artist?.photo?.deezerId ? (
                <small>
                    Photo ·{" "}
                    <a
                        href={
                            "https://www.deezer.com/artist/" +
                            artist.photo.deezerId
                        }
                        rel="noreferrer"
                    >
                        Deezer
                    </a>
                </small>
            ) : (
                artist?.photo && (
                    <small>
                        Photo · {artist.photo.author} · {artist.photo.license} ·{" "}
                        <a
                            href={
                                "https://commons.wikimedia.org/wiki/File:" +
                                encodeURIComponent(artist.photo.file)
                            }
                        >
                            Wikimedia Commons
                        </a>
                    </small>
                )
            )}
            {isChart && <Filters data={data} keyName={path} />}
            {isChart && !albums.length && (
                <p>
                    Charts appear as listeners rate albums on public profiles.
                </p>
            )}

            {track && release && (
                <AlbumSequence tracks={track.sequence} album={release.title} />
            )}
            {album && (
                <PreviewTracklist scope={album.id}>
                    <div className={css.trackHeading}>
                        <h2>Tracklist</h2>
                        <MusicPreview
                            kind="album"
                            id={album.id}
                            title={album.title}
                            artist={album.artist}
                        />
                    </div>
                    {!tracks?.length && (
                        <p>
                            The track list for this album isn’t available yet.
                        </p>
                    )}
                    {tracks?.map((t, i) => (
                        <div className={css.trackRow} key={t.trackId ?? i}>
                            <Link
                                className={css.line}
                                prefetch={false}
                                href={
                                    url("track", t.id, t.title) +
                                    (t.trackId ? "?track=" + t.trackId : "")
                                }
                            >
                                <small>{String(i + 1).padStart(2, "0")}</small>
                                <strong>{t.title}</strong>
                                <small>{duration(t.ms)}</small>
                            </Link>
                            <MusicPreview
                                compact
                                kind="track"
                                id={t.id}
                                trackId={t.trackId}
                                title={t.title}
                                artist={album.artist}
                            />
                        </div>
                    ))}
                </PreviewTracklist>
            )}
            {review && (
                <article className={css.prose}>
                    <div className={css.line}>
                        <Link href={memberURL(review.handle)}>
                            @{review.handle}
                        </Link>
                        <small>
                            <time dateTime={review.posted}>
                                {displayDate(review.posted)}
                            </time>
                        </small>
                        <b>{review.rating}/10</b>
                    </div>
                    <p>{review.body}</p>
                    <nav className="ui-music-actions" aria-label="Review links">
                        <Link className="ui-back" href="/community">
                            ← Latest reviews
                        </Link>
                        <Link className="ui-back" href={albumURL(review)}>
                            Explore {review.title} →
                        </Link>
                    </nav>
                </article>
            )}
            <Albums
                id={artist ? "albums" : undefined}
                items={
                    section === "discover"
                        ? []
                        : track
                          ? albums.slice(1)
                          : albums
                }
                ranked={ranked}
                recent={section === "new-releases"}
                title={
                    isChart
                        ? ranked
                            ? "Community ranking"
                            : "Albums"
                        : artist
                          ? "Main albums"
                          : profile
                            ? "Pinned albums"
                            : track
                              ? "Also appears on"
                              : album
                                ? "Keep listening"
                                : key
                                  ? "Releases"
                                  : section === "new-releases"
                                    ? "Latest albums"
                                    : "Listener picks"
                }
            />
            {artist && data.mainPages && data.mainPages > 1 ? (
                <nav aria-label="Main albums" className={css.line}>
                    {mainPage > 1 && (
                        <Link
                            prefetch={false}
                            href={pageUrl(mainPage - 1, otherPage) + "#albums"}
                        >
                            ← Previous
                        </Link>
                    )}
                    <span>
                        Page {mainPage} of {data.mainPages} · {data.mainCount}{" "}
                        albums
                    </span>
                    {mainPage < data.mainPages && (
                        <Link
                            prefetch={false}
                            href={pageUrl(mainPage + 1, otherPage) + "#albums"}
                        >
                            Next →
                        </Link>
                    )}
                </nav>
            ) : null}
            {data.otherCount ? (
                <div id="other" className={css.more}>
                    {data.otherPage ? (
                        <>
                            <Albums
                                title={
                                    "Other releases (" + data.otherCount + ")"
                                }
                                items={data.other}
                            />
                            <nav
                                className={css.line}
                                aria-label="More releases"
                            >
                                {data.otherPage > 1 ? (
                                    <Link
                                        prefetch={false}
                                        href={
                                            pageUrl(mainPage, otherPage - 1) +
                                            "#other"
                                        }
                                    >
                                        ← Previous
                                    </Link>
                                ) : albums.length ? (
                                    <Link
                                        href={pageUrl(mainPage, 0) + "#other"}
                                    >
                                        Show less
                                    </Link>
                                ) : null}
                                <span>
                                    Page {data.otherPage} of {data.otherPages}
                                </span>
                                {data.otherPage < data.otherPages! && (
                                    <Link
                                        prefetch={false}
                                        href={
                                            pageUrl(mainPage, otherPage + 1) +
                                            "#other"
                                        }
                                    >
                                        Next →
                                    </Link>
                                )}
                            </nav>
                        </>
                    ) : (
                        <Link
                            className={css.line}
                            prefetch={false}
                            href={pageUrl(mainPage, 1) + "#other"}
                        >
                            Other releases ({data.otherCount}) →
                        </Link>
                    )}
                </div>
            ) : null}
            {artist?.bio && (
                <details className={css.prose}>
                    <summary>About {artist.name}</summary>
                    <p>{artist.bio}</p>
                    {artist.article?.startsWith("https://") && (
                        <a href={artist.article}>Wikipedia · CC BY-SA ↗</a>
                    )}
                </details>
            )}
            {section === "new-releases" && !albums.length && (
                <p>
                    No recent albums are available right now.{" "}
                    <Link href="/discover">Explore the catalogue →</Link>
                </p>
            )}
            {section === "discover" && <Artists items={data.artists} />}
            {section !== "discover" && (
                <Reviews
                    items={reviews}
                    heading={section === "community" ? null : undefined}
                />
            )}
            {section === "community" && !reviews?.length && (
                <section className={css.prose}>
                    <h2>Write the first review</h2>
                    <p>
                        Choose an album and tell other listeners what stayed
                        with you.
                    </p>
                    <div className={css.heroActions}>
                        <ActionLink tone="primary" href="/discover">
                            Find an album to review
                        </ActionLink>
                        <Link href="/guides/first-listen">
                            A listening diary in three sentences →
                        </Link>
                    </div>
                </section>
            )}
            {section === "guides" &&
                (guide ? (
                    <article className={css.prose}>
                        {guide.sections.map(([head, body]) => (
                            <section key={head}>
                                <h2>{head}</h2>
                                <p>{body}</p>
                            </section>
                        ))}
                        <Link href="/discover">Search Discover →</Link>
                    </article>
                ) : (
                    guides.map((g) => (
                        <section className={css.prose} key={g.slug}>
                            <h2>
                                <Link href={"/guides/" + g.slug}>
                                    {g.title} →
                                </Link>
                            </h2>
                            <p>{g.intro}</p>
                        </section>
                    ))
                ))}
        </Main>
    );
}

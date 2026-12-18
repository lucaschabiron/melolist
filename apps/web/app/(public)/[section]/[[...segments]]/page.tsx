import { ratingSummary } from "../../../../lib/ratings";
import { Listen } from "../../../streaming/listen";
import { authReturn } from "../../../(auth)/return-path";
import { featuredMatch } from "../../../welcome/featured";
import { CatalogLink as Link } from "../../member";
import Form from "next/form";
import { Browse } from "../../directory";
import {
    directories,
    parseDirectory,
    directoryPath,
} from "../../../../lib/directory";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import type { Metadata } from "next";
import { groupTracks } from "../../../(app)/search-data";
import { TrackMatches } from "../../../(app)/_components/track-matches";
import { CoverArt } from "../../../(app)/_components/primitives";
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
    type List,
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
        releases?: string;
        preview?: string;
        featured?: string;
        start?: string;
    }>;
};
async function load(props: Props) {
    const { section, segments = [] } = await props.params;
    const raw = segments[0] ?? "";
    if (section === "discover" && segments.length) {
        const index = parseDirectory(segments);
        if (!index) notFound();
        if (segments[1] === "1") permanentRedirect(directoryPath(index.kind));
        const directory = await readPublic(
            "browse/" + index.kind + "?page=" + index.page,
        );
        if (!directory) notFound();
        const data: Data = { directory };
        return { section, key: "", raw, data, ...describe(section, "", data) };
    }
    let key = raw;
    if (
        ["listener", "album", "artist", "track", "review", "list"].includes(
            section,
        )
    ) {
        if (segments.length !== 1) notFound();
        key = (raw.split("~").pop() ?? "").toLowerCase();
        if (section === "listener" && !/^[a-z0-9._]{2,30}$/.test(key))
            notFound();
        if (
            section !== "listener" &&
            !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(key)
        )
            notFound();
    } else if (section === "charts") {
        if (
            segments.length &&
            (segments.length !== 2 ||
                !["genre", "year", "decade"].includes(raw))
        )
            notFound();
        key = segments.join("/");
        // Catch-all params can retain path escapes in the server render.
        if (raw === "genre" && /%[0-9a-f]{2}/i.test(key)) {
            try {
                key = decodeURIComponent(key);
            } catch {
                notFound();
            }
        }
        if (key.length > 150) notFound();
    } else if (section === "guides") {
        if (segments.length > 1) notFound();
    } else {
        if (segments.length) notFound();
        const q = (await props.searchParams).q;
        if (
            section === "discover" &&
            typeof q === "string" &&
            q.trim().length >= 2
        )
            key = q.trim().slice(0, 100);
    }
    const releases =
        section === "artist" ? (await props.searchParams).releases : undefined;
    if (
        releases !== undefined &&
        (typeof releases !== "string" || !/^([1-9]\d?|100)$/.test(releases))
    )
        notFound();
    const data = await readPage(section, key, Number(releases ?? 0));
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
    if (!data) notFound();
    if (section === "discover" && data.albums) {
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
    if (releases || preview) meta.indexable = false;
    return { section, key, data, raw, ...meta };
}
export async function generateMetadata(props: Props): Promise<Metadata> {
    const { title, description, path, picture, indexable, data } =
        await load(props);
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
            radius={2}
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
    title,
    items = [],
    ranked = false,
    recent = false,
    viewAll,
}: {
    title: string;
    items?: Album[];
    ranked?: boolean;
    recent?: boolean;
    viewAll?: string;
}) {
    if (!items.length) return null;
    if (items.some((item) => item.transition)) {
        const trail =
            items.length === 3 &&
            items.slice(1).every((item) => item.transition);
        return (
            <section>
                <h2>{trail ? "Listening trail" : "Listening order"}</h2>
                <ol className={css.trail}>
                    {items.map((item, index) => (
                        <li key={item.id}>
                            {item.transition && <p>{item.transition}</p>}
                            <Link prefetch={false} href={albumURL(item)}>
                                <b>{index + 1}</b>
                                <Art item={item} />
                                <div>
                                    <strong>{item.title}</strong>
                                    <small>{item.artist}</small>
                                </div>
                            </Link>
                        </li>
                    ))}
                </ol>
            </section>
        );
    }
    const Shelf = ranked ? "ol" : "ul";
    return (
        <section>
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
                        {a.caption && (
                            <q className="mt-2 block text-body wrap-anywhere">
                                {a.caption}
                            </q>
                        )}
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
function Reviews({ items = [] }: { items?: Review[] }) {
    if (!items.length) return null;
    return (
        <section>
            <h2>Listener reviews</h2>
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
                            · {r.posted} ·{" "}
                            <Link href={reviewURL(r)}>Read review →</Link>
                        </small>
                    </article>
                ))}
            </div>
        </section>
    );
}
function Lists({ items = [] }: { items?: List[] }) {
    if (!items.length) return null;
    return (
        <section>
            <h2>Community lists</h2>
            {items.map((l) => (
                <Link
                    key={l.id}
                    className={css.line}
                    href={url("list", l.id, l.name)}
                >
                    <strong>{l.name}</strong>
                    <small>
                        @{l.handle} · {l.count} releases →
                    </small>
                </Link>
            ))}
        </section>
    );
}
function Filters({ data, keyName }: { data: Data; keyName: string }) {
    const years = data.years ?? [];
    return (
        <nav className={css.filters} aria-label="Album chart filters">
            <Link href="/charts">All time</Link>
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
                        <details key={label} name="chart-filter">
                            <summary>{label}</summary>
                            <div>
                                {links.map(([name, href]) => (
                                    <Link
                                        aria-current={
                                            href === keyName
                                                ? "page"
                                                : undefined
                                        }
                                        prefetch={false}
                                        key={href}
                                        href={href!}
                                    >
                                        {name}
                                    </Link>
                                ))}
                            </div>
                        </details>
                    ),
            )}
        </nav>
    );
}
function duration(ms: number | null) {
    if (!ms) return "";
    const s = Math.round(ms / 1000);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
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
    const artists = data.artists ?? [];
    const people = data.people ?? [];
    const albums = data.albums ?? [];
    const songs = data.songs ?? [];
    const rows = [
        ...artists.map((a) => ({
            type: "artist",
            id: a.id,
            title: a.name,
            subtitle: ["Artist", a.detail || a.country]
                .filter(Boolean)
                .join(" · "),
            image: a.image,
            href: url("artist", a.id, a.name),
        })),
        ...albums.map((a) => ({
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
        })),
        ...songs.map((t) => ({
            type: "song",
            id: t.id,
            title: t.title,
            subtitle: ["Track", t.artist, t.album].join(" · "),
            image: thumb(t.image),
            href: url("track", t.id, t.title),
        })),
    ];
    const lookup = new Map(rows.map((r) => [r.type + r.id, r]));
    const { results, groups } = groupTracks(data.topResults ?? [], songs);
    const hits = data.topResults
        ? results.flatMap((hit) => lookup.get(hit.kind + hit.id) ?? [])
        : rows.slice(0, 8);
    const sections = [
        ["all", "Top Results"],
        ["artists", "Artists"],
        ["albums", "Albums"],
        ["songs", "Tracks"],
        ["listeners", "Listeners"],
    ] as const;
    const active = sections.some(([id]) => id === filter) ? filter : "all";
    const all = active === "all";
    const list = all ? hits : rows.filter((r) => r.type + "s" === active);
    const listeners =
        active === "listeners"
            ? people
            : all
              ? people
                    .filter(
                        (p) =>
                            !hits.length ||
                            query.startsWith("@") ||
                            (!hits.some(
                                (r) =>
                                    r.title.toLowerCase() ===
                                    query.toLowerCase(),
                            ) &&
                                p.handle === query.toLowerCase()),
                    )
                    .slice(0, 3)
              : [];
    const empty = !list.length && !listeners.length;
    return (
        <>
            <div className={css.resultsBar}>
                <div>
                    <Link href="/discover">← Discover</Link>
                    <h1>
                        Results for <span>{query}</span>
                    </h1>
                </div>
                <Search query={query} />
            </div>
            <nav
                className={css.browse + " " + css.resultTabs}
                aria-label="Filter results"
            >
                {sections.map(([key, label]) => (
                    <Link
                        key={key}
                        prefetch={false}
                        aria-current={active === key ? "page" : undefined}
                        href={
                            "/discover?q=" +
                            encodeURIComponent(query) +
                            (key === "all" ? "" : "&type=" + key)
                        }
                    >
                        {label}
                    </Link>
                ))}
            </nav>
            {empty && (
                <section>
                    <p>
                        No matches here. Try a different category or a shorter
                        search.
                    </p>
                </section>
            )}
            {active === "albums" ? (
                <Albums items={albums} title="Albums" />
            ) : (
                <ol
                    aria-label={sections.find(([key]) => key === active)?.[1]}
                    className={css.hits}
                >
                    {list.map((r, i) => (
                        <li key={r.type + r.id}>
                            <Link
                                prefetch={false}
                                href={r.href}
                                data-lead={all && i === 0}
                            >
                                <CoverArt
                                    priority={i < 3}
                                    sizes={all && i === 0 ? "84px" : "54px"}
                                    src={r.image}
                                    seed={r.id}
                                    title={r.title}
                                    className={css.art}
                                    alt=""
                                    portrait={r.type === "artist"}
                                    radius={3}
                                />
                                <div>
                                    {all && i === 0 && (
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
                                    query={query}
                                />
                            )}
                        </li>
                    ))}
                    {listeners.map(({ handle }) => (
                        <li key={handle}>
                            <Link href={memberURL(handle)}>
                                <div>
                                    <strong>@{handle}</strong>
                                    <small>Listener</small>
                                </div>
                                <span aria-hidden>›</span>
                            </Link>
                        </li>
                    ))}
                </ol>
            )}
        </>
    );
}
function Search({ query }: { query: string }) {
    return (
        <Form className={css.search} action="/discover" key={query}>
            <input
                type="search"
                minLength={2}
                maxLength={100}
                name="q"
                defaultValue={query}
                aria-label="Search music and listeners"
                placeholder="Artist, album, track or @listener"
                required
            />
            <button className={css.cta}>Search</button>
        </Form>
    );
}

export default async function Page(props: Props) {
    const { section, key, raw, data, title, description, path } =
        await load(props);
    const {
        album,
        artist,
        profile,
        track,
        albums = [],
        reviews,
        lists,
        tracks,
        review,
        list,
    } = data;
    if (
        ["artist", "track", "album", "review", "list"].includes(section) &&
        path !== "/" + section + "/" + raw &&
        (raw.includes("~") || list || review)
    ) {
        if (list || review) redirect(path);
        permanentRedirect(
            path +
                (artist && (await props.searchParams).releases
                    ? "?releases=" + data.otherPage
                    : ""),
        );
    }
    const guide =
        section === "guides" ? guides.find((g) => g.slug === key) : undefined;
    if (section === "listener" && !profile)
        return (
            <main className={css.main}>
                <h1>Profile unavailable</h1>
                <p>This profile is not visible to public visitors.</p>
            </main>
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
            <main className={css.main}>
                <Results
                    query={key}
                    data={data}
                    filter={(await props.searchParams).type}
                />
            </main>
        );
    const heading =
        album?.title ??
        track?.title ??
        list?.name ??
        (data.directory ? directories[data.directory.kind] + " A–Z" : title);
    const identity = !!(artist || release);
    const isChart = section === "charts";
    const ranked = isChart && albums[0]?.rank != null;
    return (
        <main className={css.main}>
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: graph(data, path, title, description),
                }}
            />
            {section === "discover" ? (
                <div className={css.resultsBar}>
                    <h1>{data.directory ? heading : "Discover"}</h1>
                    <Search query={key} />
                </div>
            ) : (
                <div
                    className={
                        identity
                            ? css.hero + " index-band " + css.identity
                            : css.hero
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
                                            href={directoryPath(
                                                track ? "track" : "album",
                                            )}
                                        >
                                            {track ? "Track" : release.kind}
                                        </Link>
                                        {" · "}
                                        {year(release) ?? "MeloList"}
                                        {track?.ms
                                            ? " · " + duration(track.ms)
                                            : ""}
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
                        <h1 className="index-title">{heading}</h1>
                        {release && (
                            <p>
                                <Link
                                    href={url(
                                        "artist",
                                        release.artistId,
                                        release.artist,
                                    )}
                                >
                                    <em className="editorial">
                                        {release.artist}
                                    </em>{" "}
                                    →
                                </Link>
                            </p>
                        )}
                        {track && release && (
                            <p>
                                On{" "}
                                <Link href={albumURL(release)}>
                                    {release.title}
                                </Link>
                            </p>
                        )}
                        {!!album?.votes && (
                            <p>{ratingSummary(album.rating, album.votes)}</p>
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
                        {list && (
                            <p>
                                By{" "}
                                <Link href={memberURL(list.handle)}>
                                    @{list.handle}
                                </Link>{" "}
                                · {list.count} releases
                            </p>
                        )}
                        {!artist &&
                            !release &&
                            !profile &&
                            !list &&
                            !data.directory && (
                                <p>
                                    {ranked
                                        ? chartMethod
                                        : (guide?.intro ?? description)}
                                </p>
                            )}
                        {target && (
                            <div className={css.heroActions}>
                                <Member
                                    target={target}
                                    albumTitle={album?.title}
                                />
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
                    ) : artist?.image ? (
                        <CoverArt
                            priority
                            src={artist.image}
                            portrait
                            title={artist.name}
                            seed={artist.id}
                            className={css.art}
                        />
                    ) : null}
                </div>
            )}
            {section === "discover" && (
                <>
                    <Browse directory={data.directory} />
                    <Albums
                        title="New releases"
                        items={data.recent}
                        recent
                        viewAll="/new-releases"
                    />
                </>
            )}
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

            {album && !tracks?.length && (
                <section>
                    <h2>Track list</h2>
                    <p>The track list for this album isn’t available yet.</p>
                </section>
            )}
            {tracks && tracks.length > 0 && (
                <section>
                    <h2>Track list</h2>
                    {tracks.map((t, i) => (
                        <Link
                            className={css.line}
                            prefetch={false}
                            key={i}
                            href={url("track", t.id, t.title)}
                        >
                            <small>{String(i + 1).padStart(2, "0")}</small>
                            <strong>{t.title}</strong>
                            <small>{duration(t.ms)}</small>
                        </Link>
                    ))}
                </section>
            )}
            {review && (
                <article className={css.prose}>
                    <div className={css.line}>
                        <Link href={memberURL(review.handle)}>
                            @{review.handle}
                        </Link>
                        <small>{review.posted}</small>
                        <b>{review.rating}/10</b>
                    </div>
                    <p>{review.body}</p>
                    <Link href={albumURL(review)}>
                        Explore {review.title} →
                    </Link>
                </article>
            )}
            <Albums
                items={track ? albums.slice(1) : albums}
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
                                : list
                                  ? "On this list"
                                  : key
                                    ? "Releases"
                                    : section === "new-releases"
                                      ? "Latest albums"
                                      : "Listener picks"
                }
            />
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
                                            path +
                                            "?releases=" +
                                            (data.otherPage - 1) +
                                            "#other"
                                        }
                                    >
                                        ← Previous
                                    </Link>
                                ) : albums.length ? (
                                    <Link href={path + "#other"}>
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
                                            path +
                                            "?releases=" +
                                            (data.otherPage + 1) +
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
                            href={path + "?releases=1#other"}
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
            <Lists items={lists} />
            <Reviews items={reviews} />
            {section === "discover" && !data.directory && (
                <Link className={css.line} href="/community">
                    <b>Community reviews and lists →</b>
                </Link>
            )}
            {section === "community" && !reviews?.length && !lists?.length && (
                <section className={css.prose}>
                    <h2>Write the first review</h2>
                    <p>
                        Choose an album and tell other listeners what stayed
                        with you.
                    </p>
                    <div className={css.heroActions}>
                        <Link className={css.cta} href="/discover">
                            Find an album to review
                        </Link>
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
                        <Link href="/discover">Find a record →</Link>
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
        </main>
    );
}

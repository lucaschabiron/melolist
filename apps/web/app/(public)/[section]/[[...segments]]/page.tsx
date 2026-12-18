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
    searchParams: Promise<{ q?: string; type?: string; releases?: string }>;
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
    if (!data) notFound();
    const meta = describe(section, key, data);
    if (releases) meta.indexable = false;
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
            sizes={small ? "58px" : undefined}
            src={thumb(item.image)}
            title={item.title}
            seed={item.id}
            radius={2}
            className={css.art}
        />
    );
}
function Albums({
    title,
    items = [],
    ranked = false,
}: {
    title: string;
    items?: Album[];
    ranked?: boolean;
}) {
    if (!items.length) return null;
    return (
        <section>
            <h2>{title}</h2>
            <ol className={ranked ? css.chart : css.grid}>
                {items.map((a, i) => (
                    <li key={a.id}>
                        <Link href={albumURL(a)} prefetch={false}>
                            {ranked && (
                                <em className="editorial">
                                    {String(i + 1).padStart(2, "0")}
                                </em>
                            )}
                            <Art item={a} small={ranked} />
                            <div>
                                <strong>{a.title}</strong>
                                <small>
                                    {[a.artist, year(a)]
                                        .filter(Boolean)
                                        .join(" · ")}
                                </small>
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
            </ol>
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
                            radius={500}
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
    const focus = artists.find((a) => a.id === data.focus);
    const primary = albums.filter((a) => a.byMatch);
    const sections = [
        ["all", "Top Results"],
        ["artists", "Artists"],
        ["albums", "Albums"],
        ["songs", "Songs"],
        ["listeners", "Listeners"],
    ] as const;
    const active = sections.some(([id]) => id === filter) ? filter : "all";
    const all = active === "all";
    const showFocus = focus && (all || active === "artists");
    const others = all && focus ? [] : artists.filter((a) => a !== focus);
    const songs = data.songs ?? [];
    const tracks = all
        ? songs.filter((s) => !focus || s.measured).slice(0, 5)
        : songs;
    const songsFirst =
        !!focus || tracks[0]?.title.toLowerCase() === query.toLowerCase();
    const songList =
        tracks.length && (all || active === "songs") ? (
            <section>
                <h2>{focus && all ? "Top songs" : "Songs"}</h2>
                <div className={css.songList}>
                    {tracks.map((t) => (
                        <Link
                            key={t.id}
                            prefetch={false}
                            href={url("track", t.id, t.title)}
                        >
                            <CoverArt
                                sizes="48px"
                                src={t.image}
                                seed={t.album}
                                title={t.album}
                                className={css.art}
                            />
                            <div>
                                <strong>{t.title}</strong>
                                <small>
                                    {t.artist} · {t.album}
                                </small>
                            </div>
                            <span aria-hidden>›</span>
                        </Link>
                    ))}
                </div>
            </section>
        ) : null;
    const items = all ? (focus ? primary : albums).slice(0, 6) : albums;
    const artistList =
        others.length && (all || active === "artists") ? (
            <section>
                <h2>{focus ? "Other artists" : "Artists"}</h2>
                <div className={css.otherArtists}>
                    {(all ? others.slice(0, 3) : others).map((a) => (
                        <Link
                            prefetch={false}
                            key={a.id}
                            href={url("artist", a.id, a.name)}
                        >
                            {a.image && (
                                <CoverArt
                                    sizes="48px"
                                    src={a.image}
                                    seed={a.id}
                                    title={a.name}
                                    className={css.art}
                                    radius={500}
                                />
                            )}
                            <div>
                                <strong>{a.name}</strong>
                                <small>{a.detail || a.country}</small>
                            </div>
                        </Link>
                    ))}
                </div>
            </section>
        ) : null;
    const artistFirst = !focus && !data.releasesFirst;
    const empty =
        active === "artists"
            ? !artists.length
            : active === "albums"
              ? !albums.length
              : active === "songs"
                ? !songs.length
                : active === "listeners"
                  ? !people.length
                  : !songs.length &&
                    !artists.length &&
                    !albums.length &&
                    !people.length;
    return (
        <>
            <div className={css.resultsBar}>
                <div>
                    <Link href="/discover">← Discover</Link>
                    <h1>
                        Results for <em className="editorial">{query}</em>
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
            {showFocus && focus && (
                <Link
                    className={css.match}
                    prefetch={false}
                    href={url("artist", focus.id, focus.name)}
                >
                    {focus.image ? (
                        <CoverArt
                            priority
                            sizes="134px"
                            src={focus.image}
                            seed={focus.id}
                            title={focus.name}
                            className={css.art}
                            radius={500}
                        />
                    ) : primary[0]?.image ? (
                        <Art item={primary[0]} priority />
                    ) : null}
                    <div>
                        <small>
                            Artist
                            {focus.detail || focus.country
                                ? " · " + (focus.detail || focus.country)
                                : ""}
                        </small>
                        <strong>{focus.name}</strong>
                        <span>View discography →</span>
                    </div>
                </Link>
            )}
            {songsFirst && songList}
            {artistFirst && artistList}
            {(all || active === "albums") && (
                <Albums
                    items={items}
                    title={
                        all && primary.length && focus
                            ? "Albums by " + focus.name
                            : "Albums"
                    }
                />
            )}
            {!songsFirst && songList}
            {!artistFirst && artistList}
            {!!people.length && ((all && !focus) || active === "listeners") && (
                <section>
                    <h2>Listeners</h2>
                    {people.map(({ handle }) => (
                        <Link
                            className={css.line}
                            key={handle}
                            href={memberURL(handle)}
                        >
                            @{handle} →
                        </Link>
                    ))}
                </section>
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
                placeholder="Artist, album, song or @listener"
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
    const release = album ?? review ?? (track ? albums[0] : undefined);
    const target = album
        ? "/release-groups/" + album.id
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
    const words = heading.split(" ");
    const accent = words.pop();
    const isChart = section === "charts";
    return (
        <main className={css.main}>
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: graph(data, path, title, description),
                }}
            />
            <div className={"index-band " + css.hero}>
                <div className={css.heroText}>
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
                            </>
                        ) : artist ? (
                            <Link
                                prefetch={false}
                                href={directoryPath("artist")}
                            >
                                Artist
                            </Link>
                        ) : section === "listener" ? (
                            "Listener"
                        ) : (
                            section.replace("-", " ")
                        )}
                    </span>
                    <h1 className="index-title">
                        {words.join(" ")}
                        {words.length ? " " : ""}
                        <em>{accent}</em>
                    </h1>
                    {release && (
                        <p>
                            <Link
                                href={url(
                                    "artist",
                                    release.artistId,
                                    release.artist,
                                )}
                            >
                                {release.artist} →
                            </Link>
                        </p>
                    )}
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
                                {isChart && albums.length
                                    ? chartMethod
                                    : (guide?.intro ?? description)}
                            </p>
                        )}
                    {target && <Member target={target} />}
                    {section === "discover" && <Search query={key} />}
                </div>
                {release ? (
                    <Art item={release} priority />
                ) : artist?.image ? (
                    <CoverArt
                        priority
                        src={artist.image}
                        title={artist.name}
                        seed={artist.id}
                        className={css.art}
                        radius={2}
                    />
                ) : null}
            </div>
            {section === "discover" && <Browse directory={data.directory} />}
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
            {artist?.bio && (
                <section className={css.prose}>
                    <h2>About {artist.name}</h2>
                    <p>{artist.bio}</p>
                    {artist.article?.startsWith("https://") && (
                        <a href={artist.article}>Wikipedia · CC BY-SA ↗</a>
                    )}
                </section>
            )}
            {isChart && <Filters data={data} keyName={path} />}
            {isChart && !albums.length && (
                <p>
                    Charts appear as listeners rate albums on public profiles.
                </p>
            )}
            {section === "discover" && <Artists items={data.artists} />}
            {track && <p>{duration(track.ms)}</p>}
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
                items={albums}
                ranked={isChart}
                title={
                    isChart
                        ? "Community ranking"
                        : artist
                          ? "Main albums"
                          : profile
                            ? "Pinned albums"
                            : track
                              ? "Appears on"
                              : album
                                ? "Keep listening"
                                : list
                                  ? "On this list"
                                  : key
                                    ? "Releases"
                                    : section === "new-releases"
                                      ? "Latest albums"
                                      : "Listener favourites"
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
            <Albums title="New releases" items={data.recent} />
            <Lists items={lists} />
            <Reviews items={reviews} />
            {section === "community" && !reviews?.length && !lists?.length && (
                <p>Public reviews and published lists will appear here.</p>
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

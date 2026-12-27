import { duration } from "../lib/duration";
import { ratingSummary } from "../../lib/ratings";
import { CoverArt } from "../_ui/artwork";
import { CatalogLink as Link } from "./member";
import {
    directories,
    directoryPath,
    kinds,
    pageNumbers,
    type Directory,
} from "../../lib/directory";
import { url } from "../../lib/public-music";

import css from "./public.module.css";

export function Browse({ directory }: { directory?: Directory }) {
    return (
        <>
            <nav
                className={"ui-tabs " + css.browse}
                aria-label="Browse music"
                id="browse"
            >
                <Link
                    href="/discover"
                    aria-current={!directory ? "page" : undefined}
                >
                    Discover
                </Link>
                {kinds.map((k) => (
                    <Link
                        key={k}
                        prefetch={false}
                        href={directoryPath(k)}
                        aria-current={
                            directory?.kind === k ? "true" : undefined
                        }
                    >
                        {directories[k]} A–Z
                    </Link>
                ))}
                <Link href="/guides">Listening guides</Link>
            </nav>
            {directory && <Entries directory={directory} />}
        </>
    );
}

function Entries({ directory }: { directory: Directory }) {
    const { entries, kind, page, pages, total } = directory;
    const initial = (name?: string) =>
        Array.from(name?.trim() ?? "")[0]?.toUpperCase() ?? "…";
    const first = initial(entries[0]?.display);
    const last = initial(entries.at(-1)?.display);
    return (
        <section>
            <div className={css.range}>
                <h2>
                    {directories[kind]} A–Z
                    {entries.length > 0 && (
                        <em className="editorial">
                            {" "}
                            · {first === last ? first : first + "–" + last}
                        </em>
                    )}
                </h2>
                <small>
                    {total.toLocaleString("en-US")} {kind}s · Page {page} of{" "}
                    {pages}
                </small>
            </div>
            <ol className={css.directory}>
                {entries.map((item) => (
                    <li key={item.id}>
                        <Link
                            prefetch={false}
                            href={url(kind, item.id, item.label)}
                        >
                            <CoverArt
                                sizes="48px"
                                src={item.image}
                                seed={item.id}
                                title={item.display}
                                portrait={kind === "artist"}
                                alt=""
                                className={css.art}
                            />
                            <div>
                                <strong>{item.display}</strong>
                                <small>{item.detail}</small>
                            </div>
                            {kind === "track" && (
                                <div className={css.trackInfo}>
                                    {item.average != null && (
                                        <span>
                                            <span aria-hidden="true">
                                                ★ {item.average.toFixed(1)}{" "}
                                                <span className={css.votes}>
                                                    (
                                                    {item.count?.toLocaleString(
                                                        "en-US",
                                                    )}
                                                    )
                                                </span>
                                            </span>
                                            <span className="sr-only">
                                                {ratingSummary(
                                                    item.average,
                                                    item.count,
                                                )}
                                            </span>
                                        </span>
                                    )}
                                    {item.ms != null && (
                                        <small>{duration(item.ms)}</small>
                                    )}
                                </div>
                            )}
                        </Link>
                    </li>
                ))}
            </ol>
            {pages > 1 && (
                <nav
                    aria-label={directories[kind] + " pages"}
                    className={css.pagination}
                >
                    {page > 1 && (
                        <Link
                            prefetch={false}
                            href={directoryPath(kind, page - 1)}
                            rel="prev"
                            aria-label="Previous page"
                        >
                            ←
                        </Link>
                    )}
                    {pageNumbers(page, pages).map((n) => (
                        <Link
                            aria-label={"Page " + n}
                            prefetch={false}
                            key={n}
                            href={directoryPath(kind, n)}
                            aria-current={page === n ? "page" : undefined}
                        >
                            {n}
                        </Link>
                    ))}
                    {page < pages && (
                        <Link
                            prefetch={false}
                            href={directoryPath(kind, page + 1)}
                            rel="next"
                            aria-label="Next page"
                        >
                            →
                        </Link>
                    )}
                </nav>
            )}
        </section>
    );
}

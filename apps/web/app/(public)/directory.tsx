import { CatalogLink as Link } from "./member";
import {
    directories,
    directoryPath,
    kinds,
    pageNumbers,
    type Directory,
} from "../../lib/directory";
import { url } from "../../lib/public-music";
import { CoverArt } from "../(app)/_components/primitives";
import css from "./public.module.css";

export function Browse({ directory }: { directory?: Directory }) {
    return (
        <>
            <nav className={css.browse} aria-label="Browse music">
                <Link
                    href="/discover"
                    aria-current={!directory ? "page" : undefined}
                >
                    All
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
                        {directories[k]}
                    </Link>
                ))}
            </nav>
            {directory && <Entries directory={directory} />}
        </>
    );
}

function Entries({ directory }: { directory: Directory }) {
    const { entries, kind, page, pages, total } = directory;
    return (
        <section>
            <div className={css.range}>
                <h2>
                    {entries[0]?.display} <em className="editorial">to</em>{" "}
                    {entries.at(-1)?.display}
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
                                radius={2}
                                className={css.art}
                            />
                            <div>
                                <strong>{item.display}</strong>
                                <small>{item.detail}</small>
                            </div>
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

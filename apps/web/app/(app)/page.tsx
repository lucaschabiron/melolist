import Link from "next/link";
import { CoverArt } from "./_components/primitives";
import { myLibrary } from "./my-library";

export default async function Home() {
    const library = await myLibrary();
    const { summary, listening, reviews } = await library.dashboard();
    const profile = `/profile/${encodeURIComponent(library.handle)}`;

    return (
        <main className="max-w-150 mx-auto px-6 pt-16 pb-20">
            <h1 className="text-[40px] sm:text-[46px] font-medium text-paper tracking-[-0.02em] leading-[1.05] mb-16 break-words">
                Hello, {library.handle}.
            </h1>
            <section className="mb-14">
                <div className="flex items-baseline justify-between gap-4 mb-4">
                    <h2 className="text-h3 font-medium text-paper">
                        Currently listening
                    </h2>
                    <Link
                        href="/library"
                        className="text-caption text-steel hover:text-paper"
                    >
                        Library →
                    </Link>
                </div>
                {listening.length === 0 && (
                    <p className="text-caption text-steel">
                        Search for an album and set its status to Listening to
                        see it here.
                    </p>
                )}
                <div className="flex gap-3 overflow-x-auto pb-1 -mx-6 px-6">
                    {listening.map(({ id, releaseGroup: album }) => (
                        <Link
                            href={
                                album.mbid
                                    ? `/release-groups/${album.mbid}`
                                    : "/library"
                            }
                            key={id}
                            className="flex-none w-30 flex flex-col gap-1.5 hover:opacity-85"
                        >
                            <CoverArt
                                src={album.coverArtUrl}
                                title={album.title}
                                seed={album.mbid ?? id}
                                size={120}
                            />
                            <div className="text-caption text-paper truncate">
                                {album.title}
                            </div>
                            <div className="text-micro text-steel -mt-1 truncate">
                                {album.primaryArtistCredit}
                            </div>
                        </Link>
                    ))}
                </div>
            </section>
            <section className="mb-14">
                <h2 className="text-h3 font-medium text-paper mb-4">
                    In your library
                </h2>
                <dl className="grid grid-cols-3 gap-3 py-5 border-y border-(--hairline) mb-3">
                    {[
                        ["Releases", summary.libraryItems],
                        ["Tracks rated", summary.tracksRated],
                        ["Owned", summary.owned],
                    ].map(([label, value]) => (
                        <div
                            key={label}
                            className="flex flex-col-reverse gap-1"
                        >
                            <dt className="text-caption text-steel">{label}</dt>
                            <dd className="text-2xl tabular-nums text-paper">
                                {value}
                            </dd>
                        </div>
                    ))}
                </dl>
                <p className="mb-3 text-caption text-paper">
                    Last 7 days · {summary.recentAdditions}{" "}
                    {summary.recentAdditions === 1 ? "addition" : "additions"} ·{" "}
                    {summary.recentReviews}{" "}
                    {summary.recentReviews === 1 ? "review" : "reviews"}
                </p>
                <div className="flex justify-between gap-3 text-caption text-steel">
                    <Link href={profile} className="hover:text-paper">
                        Recent activity →
                    </Link>
                    <Link
                        href={`${profile}?tab=stats`}
                        className="hover:text-paper"
                    >
                        See your stats →
                    </Link>
                </div>
            </section>
            <section>
                <div className="flex items-baseline justify-between gap-4 mb-4">
                    <h2 className="text-h3 font-medium text-paper">
                        Your recent reviews
                    </h2>
                    <Link
                        href="/reviews"
                        className="text-caption text-steel hover:text-paper"
                    >
                        All reviews →
                    </Link>
                </div>
                {reviews.length === 0 && (
                    <p className="text-caption text-steel">
                        Your reviews will appear here when you write one on an
                        album page.
                    </p>
                )}
                {reviews.map((review) => (
                    <Link
                        key={review.id}
                        href={`/reviews#review-${review.id}`}
                        className="flex gap-3.5 py-5 border-t border-(--hairline) group"
                    >
                        <CoverArt
                            src={review.releaseGroup.coverArtUrl}
                            title={review.releaseGroup.title}
                            seed={review.releaseGroup.mbid ?? review.id}
                            size={56}
                        />
                        <div className="flex flex-col gap-1 flex-1 min-w-0 text-caption text-steel">
                            <div className="truncate">
                                <span className="font-medium text-paper group-hover:underline">
                                    {review.releaseGroup.title}
                                </span>
                                {" — "}
                                {review.releaseGroup.primaryArtistCredit}
                            </div>
                            <div>
                                {review.rating.toFixed(1)} / 10 ·{" "}
                                {new Date(review.createdAt).toLocaleDateString(
                                    "en-GB",
                                    { dateStyle: "medium", timeZone: "UTC" },
                                )}
                            </div>
                            <p className="line-clamp-3 break-words leading-[1.55]">
                                {review.body}
                            </p>
                        </div>
                    </Link>
                ))}
            </section>
        </main>
    );
}

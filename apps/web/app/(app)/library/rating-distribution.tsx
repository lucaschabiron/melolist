"use client";
import Link from "next/link";
import { type CSSProperties, useState } from "react";
import { ratingInterval as interval } from "./library-data";
import css from "./library.module.css";

export function RatingDistribution({
    bins,
    average,
    linkToLibrary = false,
}: {
    linkToLibrary?: boolean;
    bins: number[];
    average: string | number | null;
}) {
    const [range, setRange] = useState<number | null>(null);
    const largest = Math.max(1, ...bins);
    const count = bins.reduce((sum, n) => sum + n, 0);
    return (
        <div className={css.distributionWrap + " text-muted text-body"}>
            <p>
                {count} rated {count === 1 ? "release" : "releases"}
                {average != null && ` · ${Number(average).toFixed(1)} average`}
            </p>
            <div className={css.histogram}>
                {bins.map((n, i) => (
                    <button
                        key={i}
                        title={interval(i)}
                        aria-label={
                            "Release count " +
                            n +
                            " · " +
                            interval(i) +
                            " out of 10"
                        }
                        aria-pressed={i === range}
                        onFocus={() => setRange(i)}
                        onClick={() => setRange(i)}
                    >
                        <small>{n}</small>{" "}
                        <span
                            style={
                                {
                                    "--portion": n / largest,
                                } as CSSProperties
                            }
                        />
                        <small>{i === 9 ? "9–10" : i}</small>
                    </button>
                ))}
            </div>
            <p role="status" className="mt-3">
                {range === null
                    ? "Select a bar to see its rating range."
                    : interval(range) +
                      " · " +
                      bins[range] +
                      (bins[range] === 1 ? " release" : " releases")}
            </p>
            {range !== null && linkToLibrary && !!bins[range] && (
                <Link
                    className={css.textLink}
                    href={"/library?rating=" + range}
                >
                    View releases rated {interval(range)} →
                </Link>
            )}
            <details className={css.ranges}>
                <summary>Ratings by range</summary>
                <table
                    className="ui-table"
                    aria-label="Releases by rating range"
                >
                    <thead>
                        <tr>
                            <th scope="col">Rating</th>
                            <th scope="col">Releases</th>
                            {linkToLibrary && <th scope="col">Library</th>}
                        </tr>
                    </thead>
                    <tbody>
                        {bins.map((n, i) => (
                            <tr key={i}>
                                <th scope="row">{interval(i)}</th>
                                <td>{n}</td>
                                {linkToLibrary && (
                                    <td>
                                        {n ? (
                                            <Link
                                                className={css.textLink}
                                                href={"/library?rating=" + i}
                                                aria-label={
                                                    "View releases rated " +
                                                    interval(i)
                                                }
                                            >
                                                View →
                                            </Link>
                                        ) : (
                                            "—"
                                        )}
                                    </td>
                                )}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </details>
        </div>
    );
}

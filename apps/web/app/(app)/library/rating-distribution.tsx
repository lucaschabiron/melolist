"use client";
import { type CSSProperties, useState } from "react";
import { ratingInterval as interval } from "./library-data";
import css from "./library.module.css";

export function RatingDistribution({
    bins,
    average,
}: {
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
                            interval(i) +
                            ", " +
                            n +
                            (n === 1 ? " release" : " releases")
                        }
                        aria-pressed={i === range}
                        onFocus={() => setRange(i)}
                        onClick={() => setRange(i)}
                    >
                        <small>{n}</small>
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
            <details className={css.distribution}>
                <summary>View rating table</summary>
                <table>
                    <thead>
                        <tr>
                            <th>Rating</th>
                            <th>Releases</th>
                        </tr>
                    </thead>
                    <tbody>
                        {bins.map((n, i) => (
                            <tr key={i}>
                                <th scope="row">{interval(i)}</th>
                                <td>{n}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </details>
        </div>
    );
}

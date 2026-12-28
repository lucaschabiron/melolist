import type { MembersReport } from "@melolist/api";
import css from "./admin.module.css";

type Props = { r: MembersReport };
const number = new Intl.NumberFormat("en").format;
const day = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
});
const percent = new Intl.NumberFormat("en", {
    style: "percent",
    maximumFractionDigits: 1,
}).format;

export function MemberTotals({ r }: Props) {
    const totals = {
        "New accounts": r.registrations,
        "Now verified": r.verified,
        "New contributors": r.activated,
        "Active members": r.active,
    };
    return (
        <dl
            className={css.totals + " " + css.memberTotals}
            aria-label="Membership totals"
        >
            {Object.entries(totals).map(([label, count]) => (
                <div key={label}>
                    <dt>{label}</dt>
                    <dd>{number(count)}</dd>
                </div>
            ))}
        </dl>
    );
}

function Bar({ count, max }: { count: number; max: number }) {
    return (
        <span className={css.meter} aria-hidden="true">
            <span style={{ width: (100 * count) / Math.max(1, max) + "%" }} />
        </span>
    );
}

export function Members({ r }: Props) {
    const { library, diary, ratings, reviews } = r.contributorsByType;
    const actions = {
        "Added an album": library,
        "Logged a listen": diary,
        "Rated a track": ratings,
        "Wrote a review": reviews,
    };
    const peak = Math.max(
        ...r.daily.map((d) => Math.max(d.active, d.registrations)),
    );
    return (
        <>
            <div className={css.members}>
                <section>
                    <h2>Daily activity</h2>
                    <p>Calendar days in UTC, including today so far.</p>
                    <table aria-label="Daily activity">
                        <thead>
                            <tr>
                                <th scope="col">Date</th>
                                <th scope="col">New accounts</th>
                                <th scope="col">Active members</th>
                            </tr>
                        </thead>
                        <tbody>
                            {r.daily
                                .slice()
                                .reverse()
                                .map((d) => (
                                    <tr key={d.day}>
                                        <th scope="row">
                                            <time dateTime={d.day}>
                                                {day.format(new Date(d.day))}
                                            </time>
                                        </th>
                                        {[d.registrations, d.active].map(
                                            (count, index) => (
                                                <td key={index}>
                                                    <div>
                                                        <Bar
                                                            count={count}
                                                            max={peak}
                                                        />
                                                        {number(count)}
                                                    </div>
                                                </td>
                                            ),
                                        )}
                                    </tr>
                                ))}
                        </tbody>
                    </table>
                </section>
                <div className={css.breakdown}>
                    <section>
                        <h2>From sign-up to first action</h2>
                        {r.registrations ? (
                            <dl>
                                <div>
                                    <dt>Email verified</dt>
                                    <dd>
                                        {number(r.verified)} of{" "}
                                        {number(r.registrations)}
                                        <strong>
                                            {percent(
                                                r.verified / r.registrations,
                                            )}
                                        </strong>
                                    </dd>
                                </div>
                                <div>
                                    <dt>First contribution</dt>
                                    <dd>
                                        {number(r.activated)} of{" "}
                                        {number(r.verified)}
                                        <strong>
                                            {r.verified
                                                ? percent(
                                                      r.activated / r.verified,
                                                  )
                                                : "—"}
                                        </strong>
                                    </dd>
                                </div>
                            </dl>
                        ) : (
                            <p>No new accounts in this period.</p>
                        )}
                        <p>
                            Only new accounts are included here. The second rate
                            uses verified sign-ups.
                        </p>
                    </section>
                    <section>
                        <h2>What members did</h2>
                        {r.active ? (
                            <dl>
                                {Object.entries(actions).map(
                                    ([label, count]) => (
                                        <div key={label}>
                                            <dt>{label}</dt>
                                            <dd>
                                                <Bar
                                                    count={count}
                                                    max={r.active}
                                                />
                                                {number(count)}
                                            </dd>
                                        </div>
                                    ),
                                )}
                            </dl>
                        ) : (
                            <p>No contributions in this period.</p>
                        )}
                        <p>
                            Each verified member counts once per activity,
                            including returning members.
                        </p>
                    </section>
                </div>
            </div>
            <details className={css.help}>
                <summary>How membership is counted</summary>
                <p>
                    New accounts include pending registrations. Verification
                    reflects the current email status. Your own account is
                    excluded throughout.
                </p>
                <p>
                    Active members created a library entry, diary entry, track
                    rating or review during this period. Edits and visits alone
                    do not count. We use creation times, even for backdated
                    listens. Deleted records no longer count.
                </p>
                <p>
                    A member active on several days counts once in the period
                    total. These figures come from account records and are
                    independent of anonymous journeys and traffic filters.
                </p>
            </details>
        </>
    );
}

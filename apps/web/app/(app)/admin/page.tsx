import type { AnalyticsReport as Report, MembersReport } from "@melolist/api";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { apiBaseUrl } from "../../../lib/config";
import { Main, PageNotice } from "../../_ui/page";
import { CoverArt } from "../../_ui/artwork";
import { ActionLink, Button } from "../../_ui/controls";
import { Members, MemberTotals } from "./members";
import { Icon } from "../../_ui/icons";
import { AdminSession, Unlock } from "./access";
import css from "./admin.module.css";

export const metadata = {
    title: "Analytics · MeloList",
    robots: { index: false, follow: false },
};

const tabs = {
    track: "Tracks",
    album: "Albums",
    artist: "Artists",
    journey: "Journeys",
} as const;
const format = new Intl.NumberFormat("en").format;
type Step = Report["journeys"][number]["steps"][number];

function href(r: Report, kind = r.kind, item?: string | null, page = 1) {
    const query = new URLSearchParams({
        kind,
        days: r.days,
        traffic: r.traffic,
    });
    if (item) query.set("item", item);
    if (page > 1) query.set("page", String(page));
    return "/admin?" + query;
}

function Filters({ r }: { r: Report | MembersReport }) {
    return (
        <form className={css.filters} action="/admin">
            <input type="hidden" name="kind" value={r.kind} />
            {r.kind !== "members" && r.item && (
                <input type="hidden" name="item" value={r.item} />
            )}
            <label>
                Period
                <select name="days" defaultValue={r.days}>
                    <option value="1">
                        {r.kind === "members" ? "Today (UTC)" : "Last 24 hours"}
                    </option>
                    <option value="7">Last 7 days</option>
                    <option value="30">Last 30 days</option>
                </select>
            </label>
            {r.kind !== "members" && (
                <label>
                    Traffic
                    <select name="traffic" defaultValue={r.traffic}>
                        <option value="all">All traffic</option>
                        <option value="standard">No automation signal</option>
                        <option value="engaged">Engaged, unflagged</option>
                        <option value="passive">No actions</option>
                        <option value="suspected">Suspected automation</option>
                    </select>
                </label>
            )}
            <Button type="submit" tone="secondary">
                Apply
            </Button>
        </form>
    );
}

function Summary({ r }: { r: Report }) {
    const totals = {
        "Page views": r.views,
        Visits: r.visits,
        "With actions": r.engaged,
        "Streaming clicks": r.clicks,
        "Sign-up requests": r.signups,
        Flagged: r.flagged,
    };
    return (
        <dl
            className={css.totals}
            aria-label={r.focus ? "Visits including this page" : "Site totals"}
        >
            {Object.entries(totals).map(([label, value]) => (
                <div key={label}>
                    <dt>{label}</dt>
                    <dd>{format(value)}</dd>
                </div>
            ))}
        </dl>
    );
}

function CatalogName({ item }: { item: Step }) {
    const name = (
        <span className={css.title}>
            {item.title}
            {item.credit && <small>{item.credit}</small>}
        </span>
    );
    if (!item.id) return name;
    return (
        <Link
            className={css.name}
            prefetch={false}
            href={item.step + "s/" + item.id}
        >
            <CoverArt
                src={item.image}
                seed={item.id}
                alt=""
                title={item.title}
                portrait={item.step === "/artist"}
                size={44}
            />
            {name}
        </Link>
    );
}

const columns = {
    views: "Views",
    visits: "Visits",
    entries: "Entries",
    engaged: "With actions",
    clicks: "Streaming clicks",
} as const;

function Catalog({ r }: { r: Report }) {
    return (
        <ol aria-label={tabs[r.kind]}>
            <li className={css.head} aria-hidden="true">
                <span>#</span>
                <span>{tabs[r.kind]}</span>
                {Object.values(columns).map((label) => (
                    <span key={label}>{label}</span>
                ))}
                <span>Journeys</span>
            </li>
            {r.items.map((row, i) => (
                <li className={css.row} key={row.id ?? i}>
                    <span className={css.rank}>{format(r.offset + i + 1)}</span>
                    <CatalogName item={row} />
                    {(Object.keys(columns) as Array<keyof typeof columns>).map(
                        (key) => (
                            <span key={key} className={css.number}>
                                <span>{columns[key]}</span>
                                {key === "views" && (
                                    <i aria-hidden="true" className={css.bar}>
                                        <i
                                            style={{
                                                width:
                                                    (100 * row.views) /
                                                        r.peakViews +
                                                    "%",
                                            }}
                                        />
                                    </i>
                                )}
                                {format(row[key])}
                            </span>
                        ),
                    )}
                    {row.id && (
                        <Link
                            prefetch={false}
                            href={href(r, r.kind, row.id)}
                            className={css.drill}
                            aria-label={
                                "Journeys for " +
                                row.title +
                                (row.credit ? " by " + row.credit : "")
                            }
                        >
                            <span>Journeys</span>
                            <Icon name="chev-right" />
                        </Link>
                    )}
                </li>
            ))}
        </ol>
    );
}

const labels: Record<string, string> = {
    "/": "Home",
    "/discover": "Discover",
    "/library": "Library",
    "/profile": "Profile",
    "/community": "Community",
    "/charts": "Charts",
    "/rankings": "Rankings",
    "/guides": "Guides",
    "/releases": "New releases",
    "/track": "Track",
    "/album": "Album",
    "/artist": "Artist",
    "streaming-opened": "Opened streaming menu",
    "streaming-clicked": "Clicked streaming link",
    "signup-requested": "Requested sign-up",
    "search-selected": "Selected a result",
    "signup-clicked": "Clicked sign up",
    "signup-started": "Started sign-up",
};
function StepLabel({ step }: { step: Step }) {
    const label = labels[step.step] ?? step.title.replaceAll("-", " ");
    if (!step.step.startsWith("/"))
        return <span className={css.event}>{label}</span>;
    if (!step.id)
        return (
            <span>
                {label}
                {step.title === "Unavailable" ? " (unavailable)" : ""}
            </span>
        );
    return (
        <Link prefetch={false} href={step.step + "s/" + step.id}>
            <small>{label}</small>
            {step.title}
            {step.credit && <small>{step.credit}</small>}
        </Link>
    );
}

function Journeys({ r }: { r: Report }) {
    return (
        <ol className={css.paths} aria-label="Ordered journeys">
            {r.journeys.map(({ steps, visits }, i) => (
                <li key={i}>
                    <div className={css.count}>
                        <strong>{format(visits)}</strong>{" "}
                        {visits === 1 ? "visit" : "visits"}
                        <small>
                            {new Intl.NumberFormat("en", {
                                style: "percent",
                                maximumFractionDigits: 1,
                            }).format(visits / r.visits)}{" "}
                            of visits
                        </small>
                    </div>
                    <ol>
                        {steps.map((step, j) => (
                            <li key={j}>
                                <StepLabel step={step} />
                                {steps.length === 1 && (
                                    <small>No next step</small>
                                )}
                                {j + 1 < steps.length && (
                                    <Icon name="chev-right" size={16} />
                                )}
                            </li>
                        ))}
                    </ol>
                </li>
            ))}
        </ol>
    );
}

function Pagination({ r }: { r: Report }) {
    if (r.pages === 1) return null;
    return (
        <nav className={css.pager} aria-label="Results">
            {r.page > 1 && (
                <ActionLink
                    prefetch={false}
                    href={href(r, r.kind, r.item, r.page - 1)}
                >
                    Previous
                </ActionLink>
            )}
            Page {r.page} of {format(r.pages)}
            {r.page < r.pages && (
                <ActionLink
                    prefetch={false}
                    href={href(r, r.kind, r.item, r.page + 1)}
                >
                    Next
                </ActionLink>
            )}
        </nav>
    );
}

function ReportTabs({ r }: { r: Report | MembersReport }) {
    const current = r.kind !== "members" && r.focus ? "journey" : r.kind;
    return (
        <nav className={"ui-tabs " + css.tabs} aria-label="Analytics reports">
            {(Object.keys(tabs) as Array<keyof typeof tabs>).map((key) => (
                <Link
                    prefetch={false}
                    key={key}
                    aria-current={current === key ? "page" : undefined}
                    href={
                        r.kind === "members"
                            ? "/admin?kind=" + key + "&days=" + r.days
                            : href(r, key)
                    }
                >
                    {tabs[key]}
                </Link>
            ))}
            <Link
                prefetch={false}
                href={"/admin?kind=members&days=" + r.days}
                aria-current={current === "members" ? "page" : undefined}
            >
                Members
            </Link>
        </nav>
    );
}

function Analytics({ r }: { r: Report | MembersReport }) {
    if (r.kind === "members")
        return (
            <>
                <MemberTotals r={r} />
                <ReportTabs r={r} />
                <Members r={r} />
            </>
        );
    const paths = r.kind === "journey" || !!r.focus;
    return (
        <>
            {r.focus && (
                <div className={css.focus}>
                    <Link prefetch={false} href={href(r)}>
                        <Icon name="chev-left" size={16} /> All{" "}
                        {tabs[r.kind].toLowerCase()}
                    </Link>
                    <h2>
                        Visits including {r.focus.title}
                        {r.focus.credit && " · " + r.focus.credit}
                    </h2>
                </div>
            )}
            <Summary r={r} />
            <ReportTabs r={r} />
            {r.count === 0 ? (
                <div className={css.empty}>
                    <h2>
                        No {paths ? "journeys" : r.kind + " views"} in this
                        selection
                    </h2>
                    <p>
                        Try a longer period or include all traffic. Only visits
                        recorded since catalog analytics was enabled appear
                        here.
                    </p>
                    <ActionLink
                        href={href(
                            { ...r, days: "30", traffic: "all" },
                            r.kind,
                            r.item,
                        )}
                        prefetch={false}
                    >
                        See all traffic
                    </ActionLink>
                </div>
            ) : paths ? (
                <Journeys r={r} />
            ) : (
                <Catalog r={r} />
            )}
            <Pagination r={r} />
            <details className={css.help}>
                <summary>How these numbers work</summary>
                <p>
                    Totals cover every measured page in the selected visits. A
                    reload, a new tab, 30 minutes of inactivity or 200 steps
                    starts a new visit. Only steps inside the selected period
                    count.
                </p>
                <p>
                    Views include repeats. Entries count visits that began on
                    that page. With actions counts visits with at least one
                    tracked action, excluding empty search results. A streaming
                    click opens a provider and does not confirm playback.
                </p>
                <p>
                    Flagged visits have a browser automation signal or six page
                    views in two seconds. Other bots may go undetected. The
                    engaged filter also excludes flagged visits.
                </p>
            </details>
        </>
    );
}

type Params = Promise<Record<string, string | string[] | undefined>>;
export default async function AdminPage({
    searchParams,
}: {
    searchParams: Params;
}) {
    const params = await searchParams;
    const url = new URL("users/me/analytics", apiBaseUrl);
    for (const key of ["kind", "days", "traffic", "page", "item"]) {
        const value = params[key];
        if (typeof value === "string") url.searchParams.set(key, value);
    }
    const response = await fetch(url, {
        headers: { cookie: (await cookies()).toString() },
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
        redirect: "error",
    }).catch(() => null);
    if (response?.status === 401) redirect("/login");
    if (response?.status === 403) return <Unlock />;
    if (response?.status === 404) notFound();
    const expires = Date.parse(response?.headers.get("x-admin-expires") ?? "");
    if (!response?.ok || !Number.isFinite(expires))
        return (
            <PageNotice
                title="Analytics unavailable"
                actions={
                    <ActionLink prefetch={false} href="/admin">
                        Reset report
                    </ActionLink>
                }
            >
                {response?.status === 400
                    ? "Choose a valid period and report."
                    : "The report could not be loaded. Try again in a moment."}
            </PageNotice>
        );
    const report: Report | MembersReport = await response.json();
    const lifetime = expires - Date.now();
    if (lifetime <= 0) return <Unlock />;
    return (
        <Main className={"ui-frame " + css.page}>
            <AdminSession lifetime={lifetime} filters={<Filters r={report} />}>
                <Analytics r={report} />
            </AdminSession>
        </Main>
    );
}

# Performance monitoring

The web process records document navigation timings through Next Web Vitals. Metrics describe the initial route of the document. Client-side transitions do not count as new page loads.

In the Railway production environment, filter the web service logs for `[web-vitals]`. Each JSON record contains a page family, screen group, connection group, metric, sample count and 75th percentile. A small screen means a viewport below 768 CSS pixels. Connection uses the browser's estimated effective type. Browsers without that estimate report unknown. The groups are approximate and do not identify a device or a carrier.

Use LCP to spot slow main content, TTFB for server or network latency, FCP for first paint, INP for interaction latency and CLS for layout movement. Times are milliseconds. CLS is unitless. At the 75th percentile, investigate LCP over 2500 ms, INP over 200 ms and CLS over 0.1. Compare groups with similar traffic. The minimum reporting threshold is too small to draw strong conclusions from one record.

The client skips account settings, authentication and consent pages, and respects Do Not Track and Global Privacy Control. It submits only fixed categories and numeric metrics to the same origin with credentials and referrer omitted. No URL, profile name, search terms, event target or visitor identifier is included. Normal infrastructure request logs are separate.

Metrics stay in bounded memory per web replica. A group is emitted after 15 minutes with at least five observations, or when the group reaches 512 observations. Small groups expire after a day. Restarting a replica clears unfinished windows. Emitted records follow Railway's log retention.

## Artist portraits

The worker fills gaps in the local artist table and prioritizes exact signed-in artist searches. It uses linked Wikipedia pages, Wikidata claims and Commons depicts tags. Alternate languages must link to the same Wikidata item. Wikimedia photos are processed into R2 WebP sizes. A unique verified Deezer artist link can supply a provider-hosted image if Commons has no candidate. Provider-hosted images are not reuploaded to R2. The artist page links to the source.

Filter the worker logs for `[portraits]`. Counts are cumulative per worker since startup. Errors count attempts including retries. The daily job key bounds repeated lookups for missing portraits. The full raw catalogue is excluded from the background sweep.

## Optional Umami analytics

For exact catalog pages and ordered paths, see [owner-only catalog analytics](admin-analytics.md). The optional first-party report reuses the event stream and keeps its catalog references out of Umami.

Create a website for `melolist.com` in the self-hosted Umami instance. MeloList calls Umami's event API directly from the browser. The dashboard, login, database and tracker script can stay private.

- Publish `/api/send` over HTTPS. Allow unauthenticated OPTIONS and POST with JSON from `https://melolist.com`. Preserve the Umami CORS headers (allow origin, POST and Content-Type) and avoid redirects, cache, access challenges or login pages on this endpoint. Forward the real client IP only through trusted proxies.
- Set `NEXT_PUBLIC_UMAMI_URL` to the public base URL (e.g. `https://stats.example.com`) and `NEXT_PUBLIC_UMAMI_WEBSITE_ID` to the website UUID on the Railway **web** service. Both are public build parameters. Never set an API key or password here. Rebuild after changing either value. Removing either and rebuilding disables collection.
- Visit the home page and a public album in an ordinary browser. In Network, verify that POST requests to the collector return 2xx, then check Umami's real-time view. Do not install a second tracker. An unavailable collector drops events without blocking navigation.

Initial page views and pathname changes count once each. Query strings and fragments are ignored. Music detail, listener and review paths are grouped. No titles, identifiers, notes or search terms are included. External referrers are reduced to the origin. Settings, authentication and OAuth pages have no page views. The browser sends screen size, language and host. Like any direct HTTP destination, the collector receives the visitor's network address and user agent. Review retention and privacy disclosures before enabling collection.

Actions use fixed paths, names and bounded properties. `signup-requested` means the signup request succeeded, not that email verification finished. `library-added` counts a new entry observed on an album page. `album-rated` and `track-rated` count saved ratings, including edits. `review-created` counts new reviews. `duel-voted` counts wins and ties. `import-applied` counts successful nonempty imports. No scores, review text, account IDs or import contents are sent. Both page views and actions respect Do Not Track and Global Privacy Control. Web Vitals remain independent.

### Journeys and segments

Use `trackAction` in `apps/web/app/lib/analytics.ts`. Extend its typed event list instead of passing arbitrary metadata to the collector. The Umami adapter sends allowlisted properties with `event` and anonymous flags with `identify`, without a distinct user ID. All messages honor Do Not Track, Global Privacy Control and the preview flag. No extra cookies, tracking IDs or browser storage are required.

| Journey | Events in order | Interpretation |
| --- | --- | --- |
| Discover | `search-submitted` → `search-selected` or `search-empty` | `source` is `discover` or `quick`. Quick search counts after results settle for 600 ms or at selection. An empty results view can also come from a direct link. |
| Browse | `catalog-clicked`, `review-clicked` | Intent to open a catalog page or review. Check the subsequent grouped page view for navigation. `target` is a route family. |
| Streaming | `streaming-opened` → `streaming-clicked` | The preferred provider can bypass the picker. Only the kind and provider are measured. An outbound click does not establish playback. |
| Account | `signup-clicked` → `signup-started` → `signup-requested`, or `login-clicked` → `login-succeeded` | Starting means the first form edit. Email verification and subsequent login may happen in different browsers. |
| Library | `rating-started` → `album-rated` or `track-rated`, `favorite-added`, `queue-added`, `listen-started` → `listen-saved` | Opening an editor is separate from saving. Counts include repeat actions. Use the database for account-level firsts and returns. |

In Journeys, start with `/track` and show both views and events. For funnels, allow intervening steps. Keep the unfiltered report as a baseline. Use these saved segment rules in Umami.

| Segment | Rule |
| --- | --- |
| No automation signal | Tag matches `^standard$` |
| Suspected automation | Tag matches `^(automated\|rapid)$` |
| Engaged visitors | Session property `engaged` is `yes` after a measured action, excluding empty results alone |
| Music explorers | Session property `explorer` is `yes` after a catalog click, search or selection |
| High intent | Session property `highIntent` is `yes` after account entry, signup activity, a provider click or opening a rating editor |
| Members | Session property `member` is `yes` after an authenticated header on a measured route, successful login or member action |

Tags apply to individual views and actions from rollout onward. WebDriver or HeadlessChrome marks automated traffic. Six measured views within two seconds in one document mark the sixth and subsequent hits as rapid for 30 seconds from the last burst. These are signals, not proof. Independent requests, full reloads and visitors who mimic normal browsers can evade them. Both categories retain their hits but do not set positive session flags. Earlier flags still apply. Umami sessions can span visits and segments can overlap. Selecting only engaged sessions biases conversion and bounce rates.

To run the Chrome checks, use a local sample catalog with a disposable verified member. Set `NEXT_PUBLIC_UMAMI_URL=https://stats.example.invalid` and a fictional valid UUID in `NEXT_PUBLIC_UMAMI_WEBSITE_ID` before building. Run `MELOLIST_UI_ANALYTICS=1 bun run test:ui analytics.pw.ts` in `apps/web` with `MELOLIST_UI_URL`, `MELOLIST_UI_EMAIL` and `MELOLIST_UI_PASSWORD` set locally. The suite intercepts the collector and outbound streaming link.

## Diary returns

Run `psql "$DATABASE_URL" -X -f docs/diary-retention.sql` with read access to the application database. The result is one aggregate row. Report `numerator` out of `denominator` alongside `return_percent`. An empty cohort has no percentage.

- The denominator counts accounts whose first saved diary entry was at least 168 hours ago. The numerator counts those accounts with another entry created on a later UTC calendar day before the 168 hours elapsed. Same-day replays can add listens but do not count as returns.
- `confirmed_listens` counts all retained diary entries, including newer accounts. A date is optional on ratings and reviews. Undated actions and imports create no diary rows. A retried log or review uses its original request ID. Changing a listening date or note leaves the creation time alone.
- The query uses the current diary, so removing entries or deleting an account removes that data from the calculation. For older accounts, migrated logs keep their original activity or save timestamps. No separate listener tracking table is needed.
- The optional `listen-saved` browser event fires only when a response confirms a new entry. Lost responses, privacy controls and blocked requests can reduce this count. Use the database for totals and returns.

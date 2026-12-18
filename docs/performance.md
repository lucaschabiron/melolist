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

Create a website for `melolist.com` in the self-hosted Umami instance. MeloList calls Umami's event API directly from the browser. The dashboard, login, database and tracker script can stay private.

- Publish `/api/send` over HTTPS. Allow unauthenticated OPTIONS and POST with JSON from `https://melolist.com`. Preserve the Umami CORS headers (allow origin, POST and Content-Type) and avoid redirects, cache, access challenges or login pages on this endpoint. Forward the real client IP only through trusted proxies.
- Set `NEXT_PUBLIC_UMAMI_URL` to the public base URL (e.g. `https://stats.example.com`) and `NEXT_PUBLIC_UMAMI_WEBSITE_ID` to the website UUID on the Railway **web** service. Both are public build parameters. Never set an API key or password here. Rebuild after changing either value. Removing either and rebuilding disables collection.
- Visit the home page and a public album in an ordinary browser. In Network, verify that POST requests to the collector return 2xx, then check Umami's real-time view. Do not install a second tracker. An unavailable collector drops events without blocking navigation.

Initial page views and pathname changes count once each. Query strings and fragments are ignored. Music detail pages can include the public slug and catalogue ID. Listener, list and review paths are grouped. External referrers are reduced to the origin. Settings, authentication and OAuth pages have no page views. The browser sends screen size, language and host. Like any direct HTTP destination, the collector receives the visitor's network address and user agent. Review retention and privacy disclosures before enabling collection.

Actions use fixed paths and names only. `signup-requested` means the signup request succeeded, not that email verification finished. `library-added` counts a new entry observed on an album page. `album-rated` and `track-rated` count saved ratings, including edits. `review-created` counts new reviews. `duel-voted` counts wins and ties. `import-applied` counts successful nonempty imports. No scores, review text, account IDs or import contents are sent. Both page views and actions respect Do Not Track and Global Privacy Control. Web Vitals remain independent.

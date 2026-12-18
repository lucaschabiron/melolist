# Performance monitoring

The web process records document navigation timings through Next Web Vitals. Metrics describe the initial route of the document. Client-side transitions do not count as new page loads.

In the Railway production environment, filter the web service logs for `[web-vitals]`. Each JSON record contains a page family, screen group, connection group, metric, sample count and 75th percentile. A small screen means a viewport below 768 CSS pixels. Connection uses the browser's estimated effective type. Browsers without that estimate report unknown. The groups are approximate and do not identify a device or a carrier.

Use LCP to spot slow main content, TTFB for server or network latency, FCP for first paint, INP for interaction latency and CLS for layout movement. Times are milliseconds. CLS is unitless. At the 75th percentile, investigate LCP over 2500 ms, INP over 200 ms and CLS over 0.1. Compare groups with similar traffic. The minimum reporting threshold is too small to draw strong conclusions from one record.

The client skips account settings, authentication and consent pages, and respects Do Not Track and Global Privacy Control. It submits only fixed categories and numeric metrics to the same origin with credentials and referrer omitted. No URL, profile name, search terms, event target or visitor identifier is included. Normal infrastructure request logs are separate.

Metrics stay in bounded memory per web replica. A group is emitted after 15 minutes with at least five observations, or when the group reaches 512 observations. Small groups expire after a day. Restarting a replica clears unfinished windows. Emitted records follow Railway's log retention.

## Artist portraits

The worker fills gaps in the local artist table and prioritizes exact signed-in artist searches. It uses linked Wikipedia pages, Wikidata claims and Commons depicts tags. Alternate languages must link to the same Wikidata item. Wikimedia photos are processed into R2 WebP sizes. A unique verified Deezer artist link can supply a provider-hosted image if Commons has no candidate. Provider-hosted images are not reuploaded to R2. The artist page links to the source.

Filter the worker logs for `[portraits]`. Counts are cumulative per worker since startup. Errors count attempts including retries. The daily job key bounds repeated lookups for missing portraits. The full raw catalogue is excluded from the background sweep.

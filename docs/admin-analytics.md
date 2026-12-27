# Catalog analytics

Open **Settings → Admin analytics** or visit `/admin`. The table ranks catalog pages by views. The title opens the music page. The arrow shows ordered journeys that include that page, including earlier steps. Identical paths share one row. The screenshots use local fixtures.

![Track views with visit, entry, engagement and streaming counts](admin-tracks.jpg)

## Enable the report

1. Apply migration `0043_audience_steps` with the usual API deployment. Keep the existing Umami configuration.
2. In the API environment, set `ADMIN_USER_ID` to **one verified Better Auth user ID**. Use the immutable `id` returned by `GET /users/me` in the intended owner's own signed-in session. Keep the response private. Never use a handle, email address, session token or client-side variable. Check that `APP_URL` matches the web origin.
3. On web, enable `NEXT_PUBLIC_CATALOG_ANALYTICS=true` at build time after reviewing the disclosure on `/privacy`. Use a secure browser context. Leave the flag unset to keep the current Umami-only setup.
4. Sign in as the owner and verify the link and report. Check another account in a separate browser. It must have no link, and `GET /users/me/analytics` must return 404. Guests get 401 from the API. Railway PR previews disable collection and access even if a setting is inherited.

Removing the API owner setting disables reads and ingestion. Rebuild web without the flag to stop requests. The cleanup job runs on API startup and hourly, even with collection disabled. Leave the additive table in place during rollback. Rolling back to an older API also stops automatic expiry.

## Read the numbers

- Choose a rolling 24-hour, 7-day or 30-day window. Totals include all measured page types in the selected visits. A visit must contain a page view in the window. Only steps within the window contribute to a path.
- A visit covers one loaded document. A reload, a new tab, 30 minutes idle or 200 steps starts a new key. There is no cross-device or returning visitor count. The visit definition differs from Umami's.
- Views count repeats. Visits count a page once per visit. Entries count views at step one. Each recording has one row across editions. Albums use release groups. Artist totals count artist page views. A recording shown on several albums uses one representative credit and cover.
- **With actions** counts visits with any tracked action other than an empty search result. **Engaged, unflagged** also removes visits with an automation signal. **No actions** includes quiet readers and can include crawlers. A flagged step classifies its entire visit within the selected window. The [signals](performance.md#journeys-and-segments) are heuristic.
- Streaming clicks are attributed to the last viewed page. They cannot establish playback. Sign-up requests count accepted submissions, including those still awaiting email verification.
- The [mobile journey view](admin-journeys.jpg) shows the order of steps. A single step means nothing else was measured in the window.

## Data flow and limits

The existing web data layer sends the usual grouped paths to Umami. The opt-in report sends a separate, credential-free POST to `/catalog/audience` for views and actions. The payload contains an in-memory random visit key, sequence number, fixed step and traffic flag, plus a catalog UUID for music views only. The API resolves legacy references to local IDs. Repeated deliveries of a position have no effect. The report never returns visit keys.

The app honors Do Not Track and Global Privacy Control. The analytics table has no account IDs, IPs, cookies, search text, review content, scores or full URLs. Standard server logs are separate. Blocked requests, invalid references, network failures and the per-replica cap of 600 accepted attempts per minute can cause undercounts. The public ingestion endpoint does not authenticate visitors. Treat counts as estimates. Earlier grouped Umami hits cannot be backfilled.

For local verification use the importer sample and the [browser suite](design-system.md#verify-a-change). Enable `MELOLIST_UI_ADMIN=1`, set the owner fixture's email and password through `MELOLIST_UI_EMAIL` and `MELOLIST_UI_PASSWORD`, and set `MELOLIST_UI_OTHER_EMAIL` to a separate local test account with the same disposable password. Use the isolated Umami URL `https://stats.example.invalid`, a dummy website UUID and the catalog flag. Never use production credentials or visitor data in tests.

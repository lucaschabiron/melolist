# Admin analytics

Open **Settings → Admin analytics** or visit `/admin`. Enter a six-digit code from the owner's authenticator. Choose **Members** for account and participation totals. The other tabs show catalog rankings and anonymous journeys. All screenshots use local fixtures.

![Member registrations, active members and contributions](admin-members.jpg)

## Enable owner access

1. Apply `0043_audience_steps` and `0044_admin_access` through the usual API migration job. Keep the API and web origins on HTTPS. HTTP is allowed for local loopback development.
2. In the API environment, set `ADMIN_USER_ID` to **one verified Better Auth user ID**. Use the immutable `id` returned by `GET /users/me` in the intended owner's own signed-in session. Keep the response private. Never use a handle, email address, session token or client-side variable. Check that `APP_URL` matches the web origin.
3. Generate a new 20-byte random key in a trusted local password manager or secret generator. Encode it as 32 uppercase Base32 characters without padding. Provision the same key manually in the owner's authenticator (TOTP, SHA-1, 6 digits, 30 seconds) and the production API secret `ADMIN_TOTP_SECRET`. Keep it out of the web service, PR environments, shell history, URLs, screenshots and logs. A missing or malformed key disables access and catalog ingestion.
4. Sign in as the owner and verify the [unlock screen](admin-unlock.jpg). The API returns 403 to the owner until a code is accepted. Verify **Lock admin**, then check another account in a separate browser. It must have no link, and `GET /users/me/analytics` must return 404. Guests get 401. Railway PR previews disable access and collection.
5. **Members** works with existing account data alone. For new catalog journeys, keep the current Umami settings and enable `NEXT_PUBLIC_CATALOG_ANALYTICS=true` on web at build time after reviewing the disclosure on `/privacy`.

### Security and recovery

The API checks the verified account ID, current Better Auth session and admin grant before either report. A successful code creates a random HttpOnly, SameSite=Strict cookie scoped to `/admin` on the web host, Secure on HTTPS. The web service forwards it to the API for server-side checks. The database holds only a digest bound to the session and key, expiry, the last accepted time step and attempt counters. A new unlock supersedes the previous grant. It expires after 15 minutes without extension. **Lock admin** revokes it immediately. Signing out ends the required login session.

The API checks the exact origin for unlock and lock requests. One step of clock drift is allowed. Simultaneous submissions are serialized per owner. The same step cannot be accepted twice. Five failures within the sliding retry window block attempts across logins and replicas for ten minutes. Wait for a new code after locking.

For a lost device, use the protected deployment account to remove the owner setting, revoke existing login sessions and replace the key before restoring access. Protect that deployment account separately. A compromised device with both cookies can still access reports until revocation or expiry. TOTP does not prevent real-time phishing.

Removing the API owner setting disables reads and ingestion. Rebuild web without the flag to stop requests. The cleanup job runs on API startup and hourly, even with collection disabled. Keep the additive tables in place during rollback. Disable the owner setting before reverting to any version without the second factor.

## Members

The report uses UTC calendar days, including today so far. The owner's account is excluded. It reads existing account and contribution records, independent of the catalog flag and traffic filters. No account is linked to a browsing journey.

- New accounts include pending registrations. Verification is the current state of accounts created in the period. The first percentage divides verified accounts by new accounts.
- New contributors are verified sign-ups with a contribution in the period. The second percentage uses those verified sign-ups as its denominator. A dash means there were none.
- Active members created a library item, diary entry, track rating or review. Each verified account counts once per day, once per category and once in the period total. Categories overlap. A login or a change to an existing rating alone does not count.
- Creation time governs backdated listens. Deleted rows stop contributing. Only aggregates leave the database. Small counts can still reveal changes in activity, so keep the report private.

[Mobile view](admin-members-mobile.jpg)

## Catalog and journeys

The table ranks catalog pages by views. The title opens the music page. The arrow shows ordered journeys including the earlier steps. Identical paths share one row. [Track rankings](admin-tracks.jpg)

- Choose a rolling 24-hour, 7-day or 30-day window. Totals include all measured page types in the selected visits. A visit must contain a page view in the window. Only steps within the window contribute to a path.
- A visit covers one loaded document. A reload, a new tab, 30 minutes idle or 200 steps starts a new key. There is no cross-device or returning visitor count. The visit definition differs from Umami's.
- Views count repeats. Visits count a page once per visit. Entries count views at step one. Each recording has one row across editions. Albums use release groups. Artist totals count artist page views. A recording shown on several albums uses one representative credit and cover.
- **With actions** counts visits with any tracked action other than an empty search result. **Engaged, unflagged** also removes visits with an automation signal. **No actions** includes quiet readers and can include crawlers. A flagged step classifies its entire visit within the selected window. The [signals](performance.md#journeys-and-segments) are heuristic.
- Streaming clicks are attributed to the last viewed page. They cannot establish playback. Sign-up requests count accepted submissions, including those still awaiting email verification.
- The [mobile journey view](admin-journeys.jpg) shows the order of steps. A single step means nothing else was measured in the window.

## Data flow and limits

The existing web data layer sends the usual grouped paths to Umami. The opt-in report sends a separate, credential-free POST to `/catalog/audience` for views and actions. The payload contains an in-memory random visit key, sequence number, fixed step and traffic flag, plus a catalog UUID for music views only. The API resolves legacy references to local IDs. Repeated deliveries of a position have no effect. The report never returns visit keys.

The app honors Do Not Track and Global Privacy Control. The analytics table has no account IDs, IPs, cookies, search text, review content, scores or full URLs. Standard server logs are separate. Blocked requests, invalid references, network failures and the per-replica cap of 600 accepted attempts per minute can cause undercounts. The public ingestion endpoint does not authenticate visitors. Treat counts as estimates. Earlier grouped Umami hits cannot be backfilled.

For local verification use the importer sample and the [browser suite](design-system.md#verify-a-change). Enable `MELOLIST_UI_ADMIN=1`, set the owner fixture's email and password through `MELOLIST_UI_EMAIL` and `MELOLIST_UI_PASSWORD`, and set `MELOLIST_UI_OTHER_EMAIL` to a separate local test account with the same disposable password. Pass the disposable local API authenticator key to Playwright as `MELOLIST_UI_TOTP`. Use the isolated Umami URL `https://stats.example.invalid`, a dummy website UUID and the catalog flag. Never use production credentials or visitor data in tests.

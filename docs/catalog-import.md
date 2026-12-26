# MeloList catalog

## Identity and ingestion

The application owns the UUIDs of artists, albums (`release_group`), editions
(`release`), recordings and compositions (`song`). An appearance
(`release_track`) belongs to a medium of an edition. A new tracklist may
replace every appearance. Use `recording.id` for durable recording data and
`release_group.id` for album data. Track ratings are unique per user and
recording. Existing reviews, diary entries and library records retain
their album IDs.

For each source, store the opaque key in `catalog_identifier` under a
provider and kind. It references exactly one entity by foreign key. Multiple
aliases can point to the same entity. In a transaction, resolve a known key
before creating a new entity. If a key already points elsewhere, reconcile
the conflict using the source evidence before making a change. A native
artist, album, edition or recording requires no external key. For an
appearance imported from another source, supply its resolved `recording_id`.

A studio recording and a live performance have separate identities. Reuse
the recording for a verified remaster of the same performance. The migration
uses the existing recording key as evidence. Different source keys stay
separate until equivalence is established. Song assignment is optional.
Matching titles alone are insufficient evidence to merge recordings or
infer compositions.

The compatibility boundary accepts both native UUIDs and previous MBIDs.
Native IDs win on collisions. Some existing payloads retain the historical
field names `mbid` and `artistMbid` as navigation keys. Use the explicit
`musicbrainzId` for external links, and `id` or `recordingId` for local links.
An unopened snapshot result can still use its external key for first access.

## Migration 0018

Drizzle applies the migration in one transaction. It creates mappings for
materialized catalog rows, backfills track and rating references, and
projects ordered profile pins to internal album IDs. Original source columns
remain available to earlier API versions and import jobs. Triggers bridge
legacy writes. For a missing recording key, a stable source track key can
identify the appearance. Without either key, supply a recording ID to reuse
an existing performance. Ratings without cached tracks retain a recording
that can be reattached on the next import.

The transaction checks rating IDs, users, scores, timestamps and recording
keys, verifies track references and checks pin counts. On failure, inspect
the cause and retry the migration. After commit, a code rollback can keep
the additive schema. New source-free rows require a compatible client. On
Railway, the API reports aggregate counts in `[catalog] identity check`.
Both missing recordings and incomplete profiles should be zero.

Set `CATALOG_LOCAL_ONLY=true` on the API to serve materialized data only.
In this mode, native search, discographies, tracklists, ratings and library
actions work without snapshot queries or remote lookups. The setting does
not stop workers already processing provider jobs. The default configuration
keeps hybrid discovery and enrichment enabled.

## MusicBrainz adapter on Railway

The API searches a compact snapshot in `mb_catalog.artist` and
`mb_catalog.album`. An album row represents a MusicBrainz release group of
any type. Keep the first artist as the storage owner and the full credit for
display. Public and member discographies also use `catalog_album_credit`
to show the same release group and rating under multiple artists.

For albums and EPs, the importer and worker follow structured MusicBrainz
credits joined by `&`, `and`, `x`, `+`, `,`, `, &` or `, and`. A leading
`presents` or `pres.` makes the first artist a presenter. Stop at any other
connector, including `feat.`, so later guests never become joint artists.

The worker checks ambiguous joint credits against Wikidata in the background.
Match a unique album by release group (P436) and people by artist ID (P434).
Treat a credited producer (P162) as secondary only when another credited artist
performs (P175), every performer maps unambiguously, and the producer has no
performing credit. Missing or conflicting evidence keeps the collaboration.
Presenters and production-only credits remain visible under Other releases
and All releases. No artist names, titles or individual IDs drive the rule.

Apply migrations `0040` and `0041` before deploying the API, worker and importer. New
exports include credits automatically. For an installed export, run the
hybrid job once with that export and `MB_BACKFILL_CREDITS=true`.
This downloads the core archive again, stages media, and streams tracks
for candidate editions without extracting the full track file to disk.
Allow time for a second pass over the compressed archive. The same run
repairs misclassified soundtrack rows in the snapshot and cache, and builds
the sparse promotion and duplicate markers. Verify a completed
`credits-hybrid-<timestamp>` in `catalog_import`, then unset the flag.

The import indexes credits. Role checks run separately with
`CATALOG_ENRICH_DAILY` enabled, outside previews and local-only mode,
subject to the worker database size guard. Every five minutes one worker
checks up to 40 groups, prioritizing unchecked groups with widely distributed
artists. Only public group IDs leave the worker. Check progress with
`SELECT count(*) FILTER (WHERE checked_at IS NULL) AS pending, count(*) AS total FROM catalog_album_credit`.
Unchanged credits retain their results across imports. Changed credits reset
the check. Completed checks become eligible again after 90 days. Transport
errors leave previous results intact.

The Main albums tab uses the same rules for every artist. A group with a
MusicBrainz `Bootleg` edition needs at least one `Official` edition to remain
eligible. A promotion, a cancelled release or a pseudo-release cannot supply
that evidence. An official pressing in either the active cache or the export
is enough. Groups without a known bootleg keep the usual treatment, including
groups with no status information. The album title has no bearing on status.
This rule runs before checking dates, matching originals or counting reissues.
Visitors can still find the group under Other releases and members under All
releases. The album URL, ratings, listens and ownership stay intact.

An all-promotional group also stays outside Main albums. An unknown
status or a non-promotional edition prevents that classification. Soundtrack
is an album category only for a primary Album. A Single or EP with that
secondary tag keeps its primary type.

To show one card for a duplicate pressing, require exactly two groups
with the same lead artist, normalized title and valid 12–14 digit barcode.
Each must have a single official edition. Match every disc, track position,
title and positive duration (within 1 ms) across at least two tracks.
If an edition lacks a medium or a tracklist is incomplete, skip the pair
and log the count. Archive, extraction and COPY failures still stop the job.
At display time also require the same known release date. Prefer the group
with more editions, then the lower MusicBrainz ID. Other releases retains
the other card. All releases retains both IDs, links and separate ratings.

Both artist pages classify the complete discography before applying filters
or pagination. Public pages show 36 main albums at a time. The `albums`
and `releases` page parameters are independent.

The selection starts with dated albums and considers soundtracks with
comparable distribution. It keeps undated albums if none are dated. Deluxe
editions and remasters can be grouped with an earlier matching title.
In catalogues with many one-off releases and
many reissues, the upper quartile of edition counts among reissues provides
a reference for that artist. Less widely issued releases are more likely
to appear if they stand apart from the main release dates. Recent studio
albums have time to accumulate editions. Small catalogues and caches without
edition counts retain their studio albums. The full catalog stays accessible
under All releases. The `canonical=true` query uses the same selection.
Dates with missing month or day default to January or the first day.

Search combines accent-insensitive artist and title prefixes with artist
aliases and sort names from `mb_catalog.alias`. Exact artist and album
combinations work in either order. Release counts help rank artists and
edition counts help rank releases. Punctuation-insensitive prefixes use
smaller indexes for popular results. When a query of 4–64 characters has
no strong match, trigram indexes shortlist substring and typo candidates
for edit-distance scoring. These indexes cover artists with at least three
editions, aliases with ten and release groups with two. The full prefix
indexes also cover rare entries. The API uses the original prefix search
until the alias transaction commits.

The main search falls back to the existing cache and remote lookup on a
complete miss. Profile pins can resolve a release group directly from its
MBID. Set `CHECK_SEARCH_ON_START=true` on the API for one deployment to log
top matches and timings for a fixed set of public examples. Disable after
verification.

Member album links use `/albums/<id>`. Old `/release-groups/<id>` links redirect
permanently. Indexed public URLs under `/album/` stay canonical.

Opening an album creates stable application IDs as needed. When there are
no tracks, the worker first tries the ListenBrainz metadata cache. It uses
the recording list’s own edition ID and requires a recording ID for each
track. A cover's edition may differ. The worker
requests editions and tracklists through the shared MusicBrainz rate limiter
and saves each page in a separate transaction. Completed pages remain
available during retries. Empty or incomplete tracklists leave previously
cached tracks intact. The API prefers the earliest official edition with
tracks. A background task also checks missing tracklists for new releases,
failed imports and albums in libraries. Its separate daily limit uses the
same value as `CATALOG_ENRICH_DAILY` and it respects the database size guard.
Pass `?edition=<edition UUID or release MBID>` to `/catalog/release-groups/:mbid`
to load another edition of the same album. Ratings and reviews belong to
the release group. Track ratings belong to recordings.

Opening an artist can enqueue profile
image enrichment. It does not import every edition. Covers initially use the
Cover Art Archive.

### Catalog artwork

Enable `CATALOG_IMAGE_CACHE=true` on the API. Configure the worker with
`IMAGES_R2_ACCOUNT_ID`, `IMAGES_R2_BUCKET`, `IMAGES_R2_ACCESS_KEY_ID`,
`IMAGES_R2_SECRET_ACCESS_KEY` and `IMAGES_R2_PUBLIC_BASE_URL`. Scope the
credentials to the public artwork bucket. The API's `R2_*` variables
continue to handle avatars separately.

Opening an album or artist queues artwork on a dedicated, rate-limited
BullMQ queue. The worker converts trusted source images to WebP and checks
the public URL before replacing the original URL in Postgres. Search and
discographies reuse these links. No bulk download runs on import.

Artist profiles are refreshed on demand. The worker uses MusicBrainz
memberships and genres and follows artist-linked Wikidata and Wikipedia
pages for text and photos. It compares up to six Commons files, checks
resolution and framing, and stores the file and attribution alongside the
profile. The reviewed photos in `packages/musicbrainz/src/artist-images.ts`
use MusicBrainz IDs and exact Commons filenames. Artist object keys include
a source hash so a replacement can bypass a cached portrait. Album keys
remain stable. An older profile is refreshed on its next visit. Subsequent
visits can refresh after 30 days or one day when the photo is missing.
During MusicBrainz overload, the worker can use the local artist and
look up a unique Wikidata item by its MusicBrainz ID (P434). It verifies
that ID before using the entry and preserves any cached genres and members.
These partial profiles become eligible for refresh after one hour.

The authenticated discography includes only the viewer's library flags
and ratings. Do not share response caches between viewers. The default
album order uses edition counts from the snapshot as a discovery aid.

Set `CHECK_R2_ON_START=true` on the worker for a deployment to check a
sample cover and two MusicBrainz artist profiles. Set `CHECK_MAILJET_ON_START=true` on the API to validate the
Mailjet request in sandbox mode without delivery. Switch these flags off
after verification.

### Running an import

Use the repository root as the build context and `apps/importer/Dockerfile`
for the one-shot `mb-import` service. Keep restart policy `NEVER`, pin the
source commit and use no public domain, persistent volume or cron schedule.
The app and importer share the migrated Postgres database via Railway's
private network. The importer requires the existing `immutable_unaccent`
function, the `catalog_import` table and migrations `0039` for edition statuses,
`0040` for album credits and `0041` for promotion and pressing evidence.

1. Check available database storage and choose an export from
   [MusicBrainz](https://data.metabrainz.org/pub/musicbrainz/data/fullexport/).
   Set `MB_EXPORT` to its timestamp directory, e.g. `20261216-002810`, and
   `DATABASE_URL` to the private Postgres service reference.
2. Deploy the pinned commit once. Check runtime logs for both SHA-256
   checks, raw counts and the estimated indexed size. A successful build
   only means the job started.
3. Check the completed rows in `catalog_import`, read-only lookup timings
   and the final container exit. Deploying an installed snapshot again
   normally verifies it. Older timestamps are rejected.

The container extracts eleven input tables and joins them in disposable
PostgreSQL storage. This requires temporary space for the archives, extracted
files, database and sorts. Production receives only the compact output.
The base catalog, edition statuses and alias indexes publish in separate
transactions. If an import stopped after publishing the base, the job reads
the core archive to complete the remaining steps. It checks that the database
is under 2.7 GB before adding aliases. The 3 GB preflight ceiling for the
base catalog is sized for a 5 GB volume with room for WAL, sorts and cached
details. Check the volume metric as well as database size.

### Backfill bootleg status on an existing catalog

Migration `0039` adds `catalog_bootleg_group`, keyed by release group MBID.
Deploy the updated API and backfill the installed export once, even if a
`bootlegs-hybrid-<timestamp>` record already exists. That first classifier
treated any non-bootleg as an official release. The v2 job updates the
affected markers in place and preserves the earlier import record. New
snapshots include this step automatically.

1. Check the latest completed `hybrid-<timestamp>` in `catalog_import`. Pin
   `mb-import` to the new code and keep `MB_EXPORT` at that timestamp.
2. Set `MB_BACKFILL_BOOTLEGS=true` for one run. The job rejects a different
   timestamp. It downloads the checksummed core archive and reads
   `release_group`, `release` and `release_status` in disposable storage.
   Budget disk for the archive, extracted files and temporary database.
3. Check for a completed `bootlegs-v2-hybrid-<timestamp>` row and inspect
   `changed_groups` and `bootleg_only` in `row_counts`. Remove the flag before
   advancing to a newer export. Repeating a completed backfill skips the
   download.

Only groups containing a bootleg need a marker. The existing `bootleg_only`
column is true when the group has no `Official` edition. A false value means
the export contains both statuses. When a group is still present in a later
export but has no known bootleg, its marker is cleared even if all statuses
became unknown.
The job applies just these changes under the catalog lock after checking the
snapshot and row count. The local subset importer collects the same evidence
while loading official tracklists. PR previews skip the bulk import.

### Future updates

Each new timestamp still downloads and transforms a full export. The job
compares that data with the published catalog on temporary disk and applies
only added and changed metadata to production. It stops for artist and album
deltas above 250,000 rows or a stale base. Each successful update records
source counts and change counts. There is no automatic schedule or live
replication.

Missing and merged IDs are retained pending redirect reconciliation.
Deleting release groups would cascade into libraries, reviews and activity.
A later merge implementation should migrate references, preserve ratings
and resolve conflicts before retiring any ID. Updates preserve cached
editions and do not automatically refresh their tracklists.

### Offline integration test

From the repository root run `bash apps/importer/test-hybrid.sh`. The test
builds the image and runs the synthetic sample in two databases inside a
network-isolated container. It checks rollback on a count mismatch, first
publish, artist aliases, a metadata delta, bootleg classification, an upgrade
on the same export, rejection of stale data and preservation of a library
rating and cache status.

## Local importer

The initial importer supports the bundled synthetic sample and extracted subsets.
Use a disposable local PostgreSQL database with the search extensions available.
Set `DATABASE_URL` to a loopback PostgreSQL URL without query parameters.

```sh
bun install --frozen-lockfile
(cd apps/api && bun run db:migrate)
(cd apps/importer && bun run import --sample)
(cd apps/importer && TEST_DATABASE_URL="$DATABASE_URL" bun test)
```

For a custom subset, run `bun run import --directory /path/to/mbdump export-id`
from `apps/importer`. Supply every file named in `src/staging.ts` in MusicBrainz
PostgreSQL COPY text format, including the derived `release_group_meta`.
Use consistent source IDs and complete media and tracklists for each official release.

Each run streams the files into temporary tables and updates the catalog in one
transaction. The `catalog_import` log records source counts, including non-official
rows. Repeating an export checks for changes. Missing catalog entities are left
alone. Only changed editions have their media and tracks rebuilt. The integration
test shadows the migrated tables with temporary copies.

## Background album enrichment

Run the API migrations first. On the existing worker with the hybrid snapshot,
Redis, MusicBrainz user agent and R2 configured, set `CATALOG_ENRICH_DAILY=200`.
Unset or zero disables this job. The base limit is capped at 250 per database
day. Tracklist and metadata backfills each use that base limit independently.
Set `CATALOG_IMPORT_DAILY=500` on the worker to raise album imports alone to
500 attempts per day. Remove the override to restore the base limit. The
first 20 attempts run in batches of up to five a minute. At 500 per day,
subsequent batches normally process five albums every 12 minutes. The
worker reports batch attempts and successes in `catalog.import` and the
active daily album limit in `catalog.health`.
Failure or a missing cover consumes an attempt. A Redis lease prevents parallel
workers from spending the same budget. Search only reads PostgreSQL.

Every week the worker expands ListenBrainz monthly and lifetime album charts
with up to 25 studio albums per charting artist and existing albums. Each
candidate gets its own audience measurement in batches of 1,000. The score is
80% log2(1 + distinct listeners) plus 20% log2(1 + listens capped at 35 per
listener), with 0.5 extra for the monthly chart. ListenBrainz represents its
contributors and has genre and regional biases. Import requires 150 listeners.
Priority favors finishing existing pages, especially those with cached covers.
Recording popularity is measured separately and refreshed after 30 days.

The worker checks the ListenBrainz cache first, then samples editions if needed.
It saves one complete track list
(up to 40 tracks) and checks the public cover before publishing a new album.
The ordinary on-demand edition fetch stays available. Portraits use the
existing queue. Missing artwork or editions can be retried after seven days.
The job stops adding albums at 10,000 active studio albums with R2 artwork and
tracks. It pauses at 3.65 GB of database data. This guard excludes WAL and
other volume contents. Monitor Railway volume usage and R2 separately.
Filter worker logs on `[enrich]` for measured candidates, ready albums,
deferred imports, database bytes and daily attempts.

## Search and artist, album and recording coverage

The weekly candidate pool also includes up to 30,000 frequently reissued
studio albums. Edition count widens retrieval only. It never substitutes
for the measured listener floor on imports. Weekly all-time, yearly and
monthly recording charts supply early track metadata for songs with at least
150 listeners. They need a unique studio album match for that exact artist
identifier and album title. Chart metadata never creates an edition or
invents track positions. The ordinary recording identity is reused as soon
as a pressing is available.

Search returns ordered `topResults` references plus independent category
lists. Both clients resolve references by kind and id. Search retrieves
title and credit matches, including aliases and fuzzy matches, independently
from songs on related albums. Mixed ranking accounts for lexical relevance,
audience, community activity, edition evidence and repeated versions.
Searches don't trigger ListenBrainz requests. Only matching recordings
already indexed in MeloList can appear in the song results.

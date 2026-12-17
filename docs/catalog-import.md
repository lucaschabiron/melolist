# MusicBrainz catalog

## Production on Railway

The API searches a compact snapshot in `mb_catalog.artist` and
`mb_catalog.album`. An album row represents a MusicBrainz release group of
any type. Discographies use the first credited artist, with the full credit
saved for display.

The Main albums tab uses the same rules for every artist. It starts with dated
albums and considers soundtracks with comparable distribution. It keeps
undated albums if none are dated. Deluxe editions and remasters can be grouped with
an earlier matching title. In catalogues with many one-off releases and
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

Opening an album creates stable application IDs as needed. The worker
requests editions and tracklists through the shared MusicBrainz rate limiter
and saves each page in a separate transaction. Completed pages remain
available during retries. Empty or incomplete tracklists leave previously
cached tracks intact. The API prefers the earliest official edition with
tracks. Pass `?edition=<release MBID>` to `/catalog/release-groups/:mbid`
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
function and `catalog_import` table.

1. Check available database storage and choose an export from
   [MusicBrainz](https://data.metabrainz.org/pub/musicbrainz/data/fullexport/).
   Set `MB_EXPORT` to its timestamp directory, e.g. `20261216-002810`, and
   `DATABASE_URL` to the private Postgres service reference.
2. Deploy the pinned commit once. Check runtime logs for both SHA-256
   checks, raw counts and the estimated indexed size. A successful build
   only means the job started.
3. Check the completed row in `catalog_import`, read-only lookup timings
   and the final container exit. Deploying the same snapshot again only
   verifies it. Older timestamps are rejected.

The container extracts nine input tables and joins them in disposable
PostgreSQL storage. This requires temporary space for the archives, extracted
files, database and sorts. Production receives only the compact output.
The base catalog and alias indexes publish in separate transactions.
On an existing snapshot without aliases, the job fetches only the core
archive, extracts the `artist` and `artist_alias` tables and adds search data.
It checks that the database is under 2.7 GB before adding aliases. The
3 GB preflight ceiling for the base catalog is sized for a 5 GB volume with
room for WAL, sorts and cached details. Check the volume metric as well as
database size.

### Future updates

Each new timestamp still downloads and transforms a full export. The job
compares that data with the published catalog on temporary disk and applies
only added and changed metadata to production. It stops for deltas above
250,000 rows or a stale base. Each successful update records source counts
and change counts. There is no automatic schedule or live replication.

Missing and merged IDs are retained pending redirect reconciliation.
Deleting release groups would cascade into libraries, reviews and activity.
A later merge implementation should migrate references, preserve ratings
and resolve conflicts before retiring any ID. Updates preserve cached
editions and do not automatically refresh their tracklists.

### Offline integration test

From the repository root run `bash apps/importer/test-hybrid.sh`. The test
builds the image and runs the synthetic sample in two databases inside a
network-isolated container. It checks rollback on a count mismatch, first
publish, artist aliases, a metadata delta and preservation of a library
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

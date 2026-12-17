# Catalog import: from on-demand fetching to a local MusicBrainz copy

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

The remaining design below describes the proposed production pipeline. Full
exports, redirects, removals, scheduling and switching off remote fetching are
still pending. Keep the existing worker in place.

## Production proposal · Dec 2026

## Why

Today the catalog fills itself lazily. When a user opens an artist or album we
don't have, the API enqueues a BullMQ job, the worker calls the MusicBrainz web
service (1 req/s), and the web app polls `/jobs/:id` until the row is `ready`.
That means:

- every cold page depends on musicbrainz.org being up and fast;
- the app carries a lot of state just for this (`profileSeedStatus`,
  `discographySeedStatus`, `releasesStatus`, `*FetchedAt`, `musicbrainz_fetch_log`,
  job polling, "seeding" UI states, hourly refresh jobs);
- search has to fall back to the remote API for anything not seeded yet.

## Decisions

| Question | Decision |
|---|---|
| Source | MusicBrainz full export (`mbdump.tar.bz2` + `mbdump-derived.tar.bz2`, optionally `mbdump-cover-art-archive.tar.bz2`), published twice weekly. Core data is CC0. |
| Updates | Re-import each new export and apply a diff. Keep the design compatible with adding hourly replication packets later. |
| Scope | All artists and release groups. Releases, media and tracks for **official** releases only. |
| Runtime fallback | None. If it's not in our DB, it doesn't exist until the next import. |

## Design

### 1. Staging schema `mb`

A separate Postgres schema holding verbatim copies of only the MusicBrainz
tables we need, loaded with `COPY` from the export's TSV files:

```
artist, artist_credit, artist_credit_name, area, iso_3166_1,
release_group, release_group_primary_type, release_group_secondary_type,
release_group_secondary_type_join, release_group_meta,
release, release_status, release_country, medium, medium_format,
track, recording,
artist_gid_redirect, release_group_gid_redirect,
release_gid_redirect, recording_gid_redirect
```

DDL comes from upstream `admin/sql/CreateTables.sql` (trimmed to these tables,
no FKs, indexes added after load). Each import loads into fresh tables
(`mb_next`), then swaps schemas. That way a failed import never leaves `mb`
half-written.

### 2. Transform: `mb` → our catalog tables

One SQL script per entity, run in dependency order. Each script is an
`INSERT … ON CONFLICT (musicbrainz_id) DO UPDATE … WHERE (row differs)`, so:

- our internal UUIDs (`artist.id`, `release_group.id`, …) **never change**, and
  user data keeps pointing at the right rows;
- unchanged rows aren't rewritten (no WAL churn, no index bloat).

Mapping notes (these match what the worker does now):

| Ours | From MusicBrainz |
|---|---|
| `artist.country` | `artist.area` → `iso_3166_1.code` (only when the area is a country) |
| `artist.founded_year` / `dissolved_year` | `begin_date_year` / `end_date_year` |
| `release_group.artist_id` | first `artist_credit_name` (position 0) of its credit |
| `release_group.primary_artist_credit` | concatenated `artist_credit_name.name + join_phrase` |
| `release_group.release_type` | same rules as `mapReleaseType` (secondary types win over primary) |
| `release_group.first_release_date` | `release_group_meta.first_release_date_*` (missing month/day → `01`) |
| `release_group.cover_art_url` | built from the MBID (Cover Art Archive URL), as today |
| `release` | only `release_status.name = 'Official'` |
| `release.release_date` / `country` | earliest `release_country` row |
| `release_track.recording_mbid` | `recording.gid` |

Today only "canonical albums" (album + no secondary types) get releases seeded.
The new import does **all** official releases, so EPs, singles, live albums and
compilations get tracklists too.

### 3. Merges and deletions (user data safety)

`user_library_item`, `user_review` and `user_activity` reference
`release_group.id` with `ON DELETE CASCADE`, and `user_track_rating` /
`user_profile.pinned_release_group_ids` hold MBIDs and IDs. **The importer must
never hard-delete a catalog row**, or user data silently disappears.

- **Merged upstream:** if an MBID now appears in `*_gid_redirect`, point all
  user rows at the surviving entity's row (handling unique-constraint
  conflicts: keep the newer review/rating). Then mark the old row
  `merged_into_id = <survivor>`. Old URLs redirect.
- **Removed upstream** (not in the export, not redirected): set
  `removed_at = now()`. Hide it from search and discographies, but keep it
  readable for users who logged it.
- **Releases, media and tracks** have no user data attached, so they can be
  replaced wholesale per release group when anything in that group changed.

New columns: `merged_into_id`, `removed_at`, and `mb_last_updated` (copied
from upstream `last_updated`, so the diff can skip unchanged rows cheaply) on
`artist`, `release_group` and `release`.

### 4. Runner

A new `apps/importer` (Bun) with a single entrypoint:

```
bun run import            # download latest export if newer than the last one imported, then load + transform
bun run import --file …   # use a local archive (dev, CI)
bun run import --sample   # small subset for local dev
```

- Reads `LATEST` from the export server, compares it with a new
  `catalog_import` table (`export_id`, `started_at`, `finished_at`, `status`,
  row counts per entity), and exits early if up to date.
- Streams the `.tar.bz2` and extracts only the files listed above (no need to
  keep the full ~7 GB archive on disk).
- Runs on Railway as a cron service (twice a week, after the export lands).
- Afterwards: `ANALYZE` and refresh search indexes (`0005_add_search_indexes`
  trigram indexes stay as-is).

For later hourly replication, the same `mb` schema can have replication
packets applied to it, and the transform reruns on changed rows. Nothing in
steps 2–3 assumes a full reload.

### 5. Things still fetched from the internet

- **Cover art:** Cover Art Archive URLs, loaded by the browser. No DB
  dependency.
- **Artist images (and maybe bios):** not in the export. Get the Wikidata QID
  from `l_artist_url` / `url` in the export and resolve images in a separate,
  occasional batch job (reusing `resolveArtistImageUrl`). Optional for v1.

### 6. What gets deleted

- `packages/queue` musicbrainz jobs, `apps/worker` fetch processors
  (the worker may survive as the image-enrichment job, or be folded into the
  importer)
- `seed_status` enum and every `*SeedStatus` / `*FetchedAt` / `lastFetchedAt`
  column, and `musicbrainz_fetch_log`
- `/jobs/:id` endpoint, the remote fallback in `/search`, and polling/"seeding"
  states in the artist and album views
- most of `packages/musicbrainz` (keep the types if useful)

## Plan

1. **Schema migration:** add `merged_into_id`, `removed_at`, `mb_last_updated`
   and the `catalog_import` table. Fix Drizzle snapshots 0006–0010 first, so
   `drizzle-kit generate` produces a correct diff.
2. **Importer, local first:** `mb` staging DDL, `COPY` loader, transform SQL.
   Test against a sample dump in docker-compose Postgres.
3. **Merge/removal handling,** with tests that create user rows on an entity,
   then simulate a merge and a removal.
4. **Full import dry run:** measure time and disk, then tune indexes and
   batch sizes.
5. **Cut over the API:** read only from local tables; remove job enqueueing,
   status fields and the search fallback.
6. **Cut over the web app:** remove polling and seeding states.
7. **Delete the old pipeline,** then deploy the importer as a Railway cron.
8. *(Later)* Wikidata image enrichment; hourly replication.

## Open questions

- **Disk on Railway:** the staging tables plus our catalog will likely need
  tens of GB. Check the plan's volume limit before the first full import.
  Fallback: load `mb` in a throwaway DB and copy only our tables across.
- **First import on prod:** run the importer from a beefier one-off machine
  against the prod DB, or let the Railway cron do it?

## Verified against the 2026-12-16 export

- `LATEST` → `20261216-002810`. Sizes: `mbdump.tar.bz2` 7 GB,
  `mbdump-derived.tar.bz2` 513 MB, `mbdump-cover-art-archive.tar.bz2` 166 MB.
  The 16 GB `mbdump-edit` archive isn't needed.
- `release_group_meta` (first release date, rating) is in `mbdump-derived`.
- **Bonus:** `mbdump-cover-art-archive` says which releases actually have a
  front image. Use it to set `cover_art_url` only when art exists, instead of
  building URLs that 404.

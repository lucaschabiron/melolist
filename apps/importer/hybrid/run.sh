#!/usr/bin/env bash
set -euo pipefail
umask 077
if [[ ${RAILWAY_ENVIRONMENT_NAME:-} =~ ^melolist-pr-[1-9][0-9]*$ ]]; then
    echo "Skipping the catalog import in a PR preview"
    exit 0
fi
scripts=$(cd "$(dirname "$0")" && pwd)
: "${DATABASE_URL:?Missing target database}" "${MB_EXPORT:?Pin a MusicBrainz export directory}"
[[ $MB_EXPORT =~ ^[0-9]{8}-[0-9]{6}$ ]] || exit 2
snapshot="hybrid-$MB_EXPORT"
work=$(mktemp -d)
cd "$work"
cleanup() {
    if [[ -f data/postmaster.pid ]]; then pg_ctl -D data -m immediate stop; fi
    rm -rf -- "$work"
}
trap cleanup EXIT
target() { psql -d "$DATABASE_URL" -X -v ON_ERROR_STOP=1 "$@"; }
scratch() { psql -X -v ON_ERROR_STOP=1 -h "$work" -U postgres -d postgres "$@"; }
previous=$(target -Atc "SELECT max(export_id) FROM catalog_import WHERE export_id LIKE 'hybrid-%' AND status='completed'")
has_search=$(target -Atc "SELECT count(*) FROM catalog_import WHERE export_id='search-$snapshot' AND status='completed'")
# v1 treated any non-bootleg (including a cancelled release) as official.
has_bootlegs=$(target -Atc "SELECT count(*) FROM catalog_import WHERE export_id='bootlegs-v2-$snapshot' AND status='completed'")
# A normal redeploy of an installed catalog must remain a cheap verification.
backfill=${MB_BACKFILL_BOOTLEGS:-false}
has_credits=$(target -Atc "SELECT count(*) FROM catalog_import WHERE export_id='credits-$snapshot' AND status='completed'")
credit_backfill=${MB_BACKFILL_CREDITS:-false}
if [[ $credit_backfill == true && $previous != "$snapshot" ]]; then
    echo 'Credit backfill requires the currently installed export' >&2
    exit 1
fi
need_credits=false
if [[ $has_credits -eq 0 && ( $previous != "$snapshot" || $credit_backfill == true ) ]]; then
    need_credits=true
    target -c "SELECT 'catalog_album_credit'::regclass,'catalog_album_evidence'::regclass"
fi
if [[ $backfill == true && $previous != "$snapshot" ]]; then
    echo 'Bootleg backfill requires the currently installed export' >&2
    exit 1
fi
if [[ $previous == "$snapshot" && $has_search -gt 0 && $need_credits == false && ( $has_bootlegs -gt 0 || $backfill != true ) ]]; then
    if [[ $has_credits -eq 0 ]]; then
        echo 'Album credits pending. Set MB_BACKFILL_CREDITS=true for a one-time backfill.'
    fi
    if [[ $has_bootlegs -eq 0 ]]; then
        echo 'Edition statuses pending. Set MB_BACKFILL_BOOTLEGS=true for a one-time backfill.'
    fi
    echo "$snapshot is already installed"
    target -v snapshot="$snapshot" -f "$scripts/verify.sql"
    exit 0
fi
if [[ $previous > $snapshot ]]; then
    echo "Refusing to downgrade $previous" >&2
    exit 1
fi
target -c "SELECT public.immutable_unaccent('Mélolist'), pg_database_size(current_database()), 'catalog_bootleg_group'::regclass"
base="https://data.metabrainz.org/pub/musicbrainz/data/fullexport/$MB_EXPORT"
download() {
    echo "Downloading $1"
    for attempt in 1 2 3 4; do
        curl -fsSL --connect-timeout 30 --speed-limit 1024 --speed-time 90 -C - "$base/$1" -o "$1" &
        pid=$!
        while kill -0 "$pid" 2>/dev/null; do
            sleep 10
            if [[ -f $1 ]]; then du -h "$1"; fi
        done
        if wait "$pid"; then break; fi
        sleep "$attempt"
    done
    grep -F "*$1" SHA256SUMS | sha256sum -c -
}
curl -fsSL --retry 4 "$base/SHA256SUMS" -o SHA256SUMS
extra=()
if [[ $previous != "$snapshot" ]]; then
    download mbdump-derived.tar.bz2
    tar -I 'lbzip2 -n 4' -xf mbdump-derived.tar.bz2 --no-same-owner mbdump/release_group_meta
    extra+=(mbdump/{artist_credit_name,iso_3166_1,release_group_primary_type,release_group_secondary_type,release_group_secondary_type_join})
elif [[ $need_credits == true ]]; then
    extra+=(mbdump/{artist_credit_name,release_group_primary_type})
fi
if [[ $previous != "$snapshot" || $has_search -eq 0 || $need_credits == true ]]; then extra+=(mbdump/artist); fi
if [[ $has_search -eq 0 ]]; then extra+=(mbdump/artist_alias); fi
if [[ $previous != "$snapshot" || $has_bootlegs -eq 0 || $need_credits == true ]]; then extra+=(mbdump/release_group); fi
if [[ $has_bootlegs -eq 0 || $need_credits == true ]]; then extra+=(mbdump/release mbdump/release_status); fi
if [[ $need_credits == true ]]; then extra+=(mbdump/medium); fi
download mbdump.tar.bz2
echo 'Extracting selected core tables'
tar -I 'lbzip2 -n 4' -xf mbdump.tar.bz2 --no-same-owner --occurrence=1 \
    "${extra[@]}"
echo 'Preparing temporary database'
initdb -D data --no-sync --auth=trust --encoding=UTF8 --locale=C.UTF-8 -U postgres > init.log
pg_ctl -D data -l "$work/pg.log" -o "-h '' -k $work -F -c shared_buffers=128MB -c jit=off" start
publish_search() {
    scratch -f "$scripts/read-aliases.sql"
    names=$(scratch -Atc 'SELECT count(*) FROM names')
    size=$(target -Atc 'SELECT pg_database_size(current_database())')
    echo "Preparing search for $names alternate names. Current database $size bytes"
    if (( names < 100000 || names > 5000000 || size > 2700000000 )); then
        echo 'Unexpected alias count or insufficient space' >&2
        exit 1
    fi
    target -v snapshot="$snapshot" -v expected="$names" -f "$scripts/search.sql"
}
if [[ $previous != "$snapshot" ]]; then
    scratch -f "$scripts/prepare.sql"
    artists=$(scratch -Atc 'SELECT count(*) FROM mb_catalog.artist')
    albums=$(scratch -Atc 'SELECT count(*) FROM mb_catalog.album')
    bytes=$(scratch -Atc "SELECT pg_total_relation_size('mb_catalog.artist') + pg_total_relation_size('mb_catalog.album')")
    used=$(target -Atc 'SELECT pg_database_size(current_database())')
    echo "$snapshot has $artists artists, $albums release groups, $bytes bytes with indexes. Target currently $used bytes."
    # Leave room for WAL, temporary sorts, index size variation and the live cache.
    if (( artists < 2000000 || albums < 3000000 || bytes > 3000000000 ||
          used > 3000000000 )) || [[ -z $previous && $((used+bytes)) -gt 3000000000 ]]; then
        echo 'Refusing incomplete or oversized import' >&2
        exit 1
    fi
    if [[ -z $previous ]]; then
        scratch -f "$scripts/export.sql"
        action=publish
    else
        target -c "\copy mb_catalog.artist to 'previous-artists.tsv'"
        target -c "\copy mb_catalog.album to 'previous-albums.tsv'"
        scratch -f "$scripts/changes.sql"
        if (( $(wc -l < artists.tsv) + $(wc -l < albums.tsv) > 250000 )); then
            echo 'Unexpectedly large delta. Check source and storage before proceeding.' >&2
            exit 1
        fi
        action=update
    fi
    target -v snapshot="$snapshot" -v previous="$previous" -v expected_artists="$artists" -v expected_albums="$albums" -f "$scripts/$action.sql"
fi
if [[ $has_bootlegs -eq 0 ]]; then
    target -c "\copy catalog_bootleg_group (mbid,bootleg_only) to 'previous-bootlegs.tsv'"
    changes=$(scratch -qAt -f "$scripts/read-bootlegs.sql")
    used=$(target -Atc 'SELECT pg_database_size(current_database())')
    echo "Preparing edition status changes for $changes groups. Current database $used bytes"
    if [[ ! $changes =~ ^[0-9]+$ ]] || (( used > 3000000000 )); then
        echo 'Invalid bootleg delta or insufficient space' >&2
        exit 1
    fi
    target -v snapshot="$snapshot" -v expected="$changes" -f "$scripts/bootlegs.sql"
fi
if [[ $need_credits == true ]]; then
    export CREDIT_SCRIPTS="$scripts"
    target -c "\copy (SELECT mbid,promotion_only,duplicate_key FROM catalog_album_evidence) to 'previous-evidence.tsv'"
    target -c "\copy (SELECT mbid FROM mb_catalog.album WHERE kind='soundtrack') to 'soundtracks.tsv'"
    target -c "\copy (SELECT group_mbid,artists,presenter FROM catalog_album_credit) to 'previous-credits.tsv'"
    changes=$(scratch -qAt -f "$scripts/read-credits.sql")
    used=$(target -Atc 'SELECT pg_database_size(current_database())')
    if [[ ! $changes =~ ^[0-9]+$ ]] || (( used > 3000000000 )); then
        echo 'Invalid credit delta or insufficient space' >&2
        exit 1
    fi
    target -v snapshot="$snapshot" -v expected="$changes" -f "$scripts/credits.sql"
fi
if [[ $has_search -eq 0 ]]; then publish_search; fi
target -v snapshot="$snapshot" -f "$scripts/verify.sql"
echo "Published $snapshot"

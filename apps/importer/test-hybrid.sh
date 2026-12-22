#!/usr/bin/env bash
# Run from the repository root. Both databases live only inside the test container.
set -euo pipefail
docker build -t melolist-hybrid-test -f apps/importer/Dockerfile .
tar -cf - apps/api/drizzle/*.sql apps/importer/sample | docker run --rm -i \
    --network=none --entrypoint bash melolist-hybrid-test -ec "$(cat <<'TEST'
cd "$(mktemp -d)"
tar -xf -
ln -s apps/importer/sample mbdump
initdb -D data --no-sync --auth=trust --encoding=UTF8 --locale=C.UTF-8 -U postgres >/dev/null
pg_ctl -D data -l "$PWD/pg.log" -o "-h '' -k $PWD -F" start
export PGHOST="$PWD" PGUSER=postgres
target() { psql -X -q -v ON_ERROR_STOP=1 -d postgres "$@"; }
scratch() { psql -X -q -v ON_ERROR_STOP=1 -d scratch "$@"; }
target -c "CREATE DATABASE scratch"
for migration in apps/api/drizzle/*.sql; do target -1 -f "$migration"; done
scratch -f /import/prepare.sql
scratch -f /import/export.sql
if target -v snapshot=broken -v expected_artists=2 -v expected_albums=2 -f /import/publish.sql 2>rollback.log; then
    echo "Expected incomplete import to fail" >&2
    exit 1
fi
grep -q 'Published counts do not match' rollback.log
target -v snapshot=hybrid-1 -v expected_artists=2 -v expected_albums=1 -f /import/publish.sql
# The installed snapshot may predate edition status indexing.
read_bootlegs() {
    target -c "\copy catalog_bootleg_group (mbid,bootleg_only) to 'previous-bootlegs.tsv'"
    changes=$(scratch -qAt -f /import/read-bootlegs.sql)
}
cp mbdump/release mixed.tsv
tail -n 1 mixed.tsv > mbdump/release
read_bootlegs
test "$changes" = 1
if target -v snapshot=hybrid-1 -v expected=2 -f /import/bootlegs.sql 2>invalid.log; then
    echo "Expected a status count mismatch to fail" >&2
    exit 1
fi
grep -q 'Bootleg delta count mismatch' invalid.log
test "$(target -Atc "SELECT count(*) FROM catalog_bootleg_group")" -eq 0
# Correct a previously mixed group for Promotion, Cancelled and Pseudo-Release.
target -c "INSERT INTO catalog_bootleg_group SELECT mbid,false FROM mb_catalog.album"
for status in 3 4 5; do
    awk -F '\t' -v status="$status" 'BEGIN { OFS=FS } NR==1 { $6=status } { print }' mixed.tsv > mbdump/release
    read_bootlegs
    test "$changes" = 1
    test "$(cut -f 2 bootlegs.tsv)" = t
done
target -v snapshot=hybrid-1 -v expected="$changes" -f /import/bootlegs.sql
test "$(target -Atc "SELECT mbid,bootleg_only FROM catalog_bootleg_group")" = '00000000-0000-4000-8000-000000000100|t'
# A group still in the export can lose its last known edition status.
awk -F '\t' 'BEGIN { OFS=FS } { $6="\\N"; print }' mixed.tsv > mbdump/release
read_bootlegs
test "$changes" = 1
test "$(cut -f 2 bootlegs.tsv)" = '\N'
target <<'SQL'
INSERT INTO "user" (id,name,email) VALUES ('listener','Listener','listener@example.test');
INSERT INTO artist (musicbrainz_id,name) SELECT mbid,name FROM mb_catalog.artist;
INSERT INTO release_group (musicbrainz_id,artist_id,primary_artist_credit,title,releases_status)
SELECT g.mbid,a.id,g.credit,g.title,'ready' FROM mb_catalog.album g JOIN artist a ON a.musicbrainz_id=g.artist_mbid;
INSERT INTO user_library_item (user_id,release_group_id,rating) SELECT 'listener',id,85 FROM release_group;
\copy mb_catalog.artist to 'previous-artists.tsv'
\copy mb_catalog.album to 'previous-albums.tsv'
SQL
scratch -c "UPDATE mb_catalog.album SET title='Revised'"
scratch -c "UPDATE mb_catalog.artist SET name='Updated' WHERE name='Paper Kites Demo'"
scratch -f /import/changes.sql
test "$(wc -l < artists.tsv)" -eq 1
test "$(wc -l < albums.tsv)" -eq 1
target -v snapshot=hybrid-2 -v previous=hybrid-1 -v expected_artists=2 -v expected_albums=1 -f /import/update.sql
cp mixed.tsv mbdump/release
read_bootlegs
if target -v snapshot=hybrid-1 -v expected=1 -f /import/bootlegs.sql 2>stale.log; then
    echo "Expected a stale status update to fail" >&2
    exit 1
fi
grep -q 'Stale bootleg snapshot' stale.log
test "$(target -Atc "SELECT bootleg_only FROM catalog_bootleg_group")" = t
test "$changes" = 1
target -v snapshot=hybrid-2 -v expected="$changes" -f /import/bootlegs.sql
test "$(target -Atc "SELECT bootleg_only FROM catalog_bootleg_group")" = f
read_bootlegs
test "$changes" = 0
test ! -s bootlegs.tsv
head -n 1 mixed.tsv > mbdump/release
read_bootlegs
test "$changes" = 1
test "$(cut -f 2 bootlegs.tsv)" = '\N'
# Edition status can change without altering any album or artist metadata.
: > artists.tsv
: > albums.tsv
export MB_EXPORT=20260101-000000 DATABASE_URL=postgres
snapshot="hybrid-$MB_EXPORT"
target -v snapshot="$snapshot" -v previous=hybrid-2 -v expected_artists=2 -v expected_albums=1 -f /import/update.sql
scratch -f /import/read-aliases.sql
target -v snapshot="$snapshot" -v expected=1 -f /import/search.sql
test "$(target -Atc "SELECT label FROM mb_catalog.alias WHERE k=mb_catalog.fold('kites demo')")" = "Kites Demo"
# An older classifier on this export still needs a backfill. Neither an
# ordinary redeploy nor a second backfill may attempt a download.
target -c "INSERT INTO catalog_import (export_id,status) VALUES ('bootlegs-$snapshot','completed')"
MB_BACKFILL_BOOTLEGS=false bash /import/run.sh > pending.log
grep -q 'Edition statuses pending' pending.log
target -v snapshot="$snapshot" -v expected="$changes" -f /import/bootlegs.sql
MB_BACKFILL_BOOTLEGS=true bash /import/run.sh > verified.log
grep -q "bootlegs-v2-$snapshot" verified.log
test "$(target -Atc "SELECT count(*) FROM catalog_import WHERE export_id='bootlegs-$snapshot' AND status='completed'")" -eq 1
test "$(target -Atc "SELECT count(*) FROM catalog_bootleg_group")" -eq 0
test "$(target -Atc "SELECT rating,title,name,releases_status FROM user_library_item i JOIN release_group g ON i.release_group_id=g.id JOIN artist a ON g.artist_id=a.id")" = '85|Revised|Updated|ready'
echo 'Hybrid import, rollback, bootleg status, metadata delta and saved library checks passed.'
TEST
)"

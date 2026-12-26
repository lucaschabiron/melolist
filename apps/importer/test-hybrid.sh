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
# Upgrade a legacy snapshot where the soundtrack tag hid the EP type.
target -c "UPDATE mb_catalog.album SET kind='soundtrack',secondary='{Soundtrack}'"
read_credits() {
    export CREDIT_SCRIPTS="/import/"
    target -c "\copy (SELECT mbid,promotion_only,duplicate_key FROM catalog_album_evidence) to 'previous-evidence.tsv'"
    target -c "\copy (SELECT mbid FROM mb_catalog.album WHERE kind='soundtrack') to 'soundtracks.tsv'"
    target -c "\copy (SELECT group_mbid,artists,presenter FROM catalog_album_credit) to 'previous-credits.tsv'"
    credit_changes=$(scratch -qAt -f /import/read-credits.sql)
}
read_credits
test "$credit_changes" = 1
target -v snapshot=hybrid-1 -v expected=1 -f /import/credits.sql
test "$(target -Atc 'SELECT kind FROM mb_catalog.album')" = ep
test "$(target -Atc "SELECT artists[2] FROM catalog_album_credit WHERE group_mbid='00000000-0000-4000-8000-000000000100'")" = '00000000-0000-4000-8000-000000000002'
target -c "UPDATE catalog_album_credit SET checked_at=now(),producer_only=artists[1:1]"
read_credits
test "$credit_changes" = 0
test "$(target -Atc "SELECT producer_only[1]=artists[1] FROM catalog_album_credit")" = t
sed 's/&/presents/' mbdump/artist_credit_name > presented.tsv
cp mbdump/artist_credit_name joint.tsv
cp presented.tsv mbdump/artist_credit_name
read_credits
test "$credit_changes" = 1
test "$(cut -f 3 credits.tsv)" = '00000000-0000-4000-8000-000000000001'
cp joint.tsv mbdump/artist_credit_name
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
sed 's/&/feat./' mbdump/artist_credit_name > guest.tsv
cp guest.tsv mbdump/artist_credit_name
awk -F '\t' 'BEGIN { OFS=FS } { $6=3; print }' mixed.tsv > mbdump/release
read_credits
test "$credit_changes" = 1
if target -v snapshot=hybrid-1 -v expected=1 -f /import/credits.sql 2>stale-credit.log; then exit 1; fi
grep -q 'Stale credit snapshot' stale-credit.log
target -v snapshot=hybrid-2 -v expected=1 -f /import/credits.sql
test "$(target -Atc "SELECT count(*) FROM catalog_album_credit WHERE group_mbid='00000000-0000-4000-8000-000000000100'")" = 0
test "$(target -Atc 'SELECT promotion_only FROM catalog_album_evidence')" = t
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
grep -q 'Album credits pending' pending.log
target -v snapshot="$snapshot" -v expected="$changes" -f /import/bootlegs.sql
read_credits
target -v snapshot="$snapshot" -v expected="$credit_changes" -f /import/credits.sql
test "$(target -Atc 'SELECT count(*) FROM catalog_album_evidence')" = 0
MB_BACKFILL_BOOTLEGS=true MB_BACKFILL_CREDITS=true bash /import/run.sh > verified.log
grep -q "credits-$snapshot" verified.log
grep -q "bootlegs-v2-$snapshot" verified.log
test "$(target -Atc "SELECT count(*) FROM catalog_import WHERE export_id='bootlegs-$snapshot' AND status='completed'")" -eq 1
test "$(target -Atc "SELECT count(*) FROM catalog_bootleg_group")" -eq 0
test "$(target -Atc "SELECT rating,title,name,releases_status FROM user_library_item i JOIN release_group g ON i.release_group_id=g.id JOIN artist a ON g.artist_id=a.id")" = '85|Revised|Updated|ready'
# Candidate pressings must match through the streaming extraction path.
sed 's/EP/Album/' mbdump/release_group_primary_type > types.tsv
cp types.tsv mbdump/release_group_primary_type
sed 's/100/101/g' mbdump/release_group > second.tsv
cat second.tsv >> mbdump/release_group
awk -F '\t' 'BEGIN { OFS=FS } NR==1 {
    $10="1234567890128"; print; $1=202; sub(/200$/, "202", $2); $5=101; print
}' mixed.tsv > mbdump/release
sed 's/300/301/g; s/200/202/' mbdump/medium > second.tsv
cat second.tsv >> mbdump/medium
sed 's/300/301/; s/180000/180001/' mbdump/track > second.tsv
cat second.tsv >> mbdump/track
read_credits
test "$credit_changes" = 2
test "$(cut -f 5 credits.tsv | sort -u)" = '00000000-0000-4000-8000-000000000100'
# Missing media and partial tracklists must only disqualify their own pair.
# The other two matching editions must still reach the delta unchanged.
sed 's/100/102/g; s/101/103/g' mbdump/release_group > extra-groups.tsv
cat extra-groups.tsv >> mbdump/release_group
awk -F '\t' 'BEGIN { OFS=FS } {
    $1=203+NR; sub(/[0-9][0-9][0-9]$/, $1, $2); $5+=2; $10="1234567890135"; print
}' mbdump/release > extra-editions.tsv
cat extra-editions.tsv >> mbdump/release
head -n 1 mbdump/medium | sed 's/300/302/g; s/200/204/' > extra-medium.tsv
cat extra-medium.tsv >> mbdump/medium
head -n 2 mbdump/track | sed 's/300/302/' > extra-tracks.tsv
cat extra-tracks.tsv >> mbdump/track
only_complete_pair() {
    read_credits
    test "$credit_changes" = 2
    test "$(cut -f 5 credits.tsv | sort -u)" = '00000000-0000-4000-8000-000000000100'
}
only_complete_pair
# Both editions now have matching tracks, but one declares an extra track.
sed 's/302/303/g; s/204/205/' extra-medium.tsv | awk -F '\t' 'BEGIN { OFS=FS } { $8=3; print }' >> mbdump/medium
sed 's/302/303/' extra-tracks.tsv >> mbdump/track
only_complete_pair
sed 's/180001/181000/' mbdump/track > changed.tsv
cp changed.tsv mbdump/track
read_credits
test "$credit_changes" = 0
# A failed extraction must still prevent the entire delta from being published.
mv mbdump/track tracks.tsv
if read_credits 2>missing-track.log; then
    echo 'Expected a missing track file and archive to fail' >&2
    exit 1
fi
grep -q 'pressing-rows.sh.*track' missing-track.log
echo 'Hybrid import, rollback, status, credits, duplicate pressings and saved library checks passed.'
TEST
)"

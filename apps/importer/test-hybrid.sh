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
for migration in apps/api/drizzle/*.sql; do target -f "$migration"; done
scratch -f /import/prepare.sql
scratch -f /import/export.sql
if target -v snapshot=broken -v expected_artists=2 -v expected_albums=2 -f /import/publish.sql 2>rollback.log; then
    echo "Expected incomplete import to fail" >&2
    exit 1
fi
grep -q 'Published counts do not match' rollback.log
target -v snapshot=hybrid-1 -v expected_artists=2 -v expected_albums=1 -f /import/publish.sql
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
test "$(wc -l < artists.tsv)" = 1
test "$(wc -l < albums.tsv)" = 1
target -v snapshot=hybrid-2 -v previous=hybrid-1 -v expected_artists=2 -v expected_albums=1 -f /import/update.sql
test "$(target -Atc "SELECT rating,title,name,releases_status FROM user_library_item i JOIN release_group g ON i.release_group_id=g.id JOIN artist a ON g.artist_id=a.id")" = '85|Revised|Updated|ready'
scratch -f /import/read-aliases.sql
target -v snapshot=hybrid-2 -v expected=1 -f /import/search.sql
test "$(target -Atc "SELECT label FROM mb_catalog.alias WHERE k=mb_catalog.fold('kites demo')")" = "Kites Demo"
target -v snapshot=hybrid-2 -f /import/verify.sql
echo 'Hybrid import, rollback, metadata delta and saved library checks passed.'
TEST
)"

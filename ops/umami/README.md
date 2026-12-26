# MeloList analytics retention

This job runs on the self-hosted **Umami 3.5 PostgreSQL** instance, separately from Railway. Never run it against the MeloList application database. Check the tables, event types and date columns again before changing Umami versions.

The timer runs daily at 00:15 UTC and catches up after downtime. The SQL requires exactly one active website with the domain `melolist.com`. It replaces detail older than one calendar year with site-wide monthly counts in one transaction. No visitor IDs, paths, device information or event properties go into the archive. A session crossing the cutoff keeps its join key for recent events and loses its old metadata. Backups expire separately. After a restore, rerun the job before reopening analytics.

## Read the history

The Umami dashboard covers recent data. Query the combined history in the Umami database with

```sql
SELECT * FROM melolist_stats.monthly ORDER BY month;
```

Each UTC month includes page views (type 1), actions (type 2), and distinct visits and sessions with a page view. These last two counts are monthly, so adding them across months can count the same visit or session twice. The archive counts a visit or session when its final page view for that month expires. Until then the live data counts it. Do not backfill previously archived events.

## Verify and operate

Run the regression test from this directory on a disposable local PostgreSQL cluster. It requires an empty database with this exact name and checks two passes, the cutoff, related data, and isolation from other sites.

```sh
createdb umami_retention_test
psql -X -v ON_ERROR_STOP=1 -d umami_retention_test -f test.sql
```

Before installation, verify the backup and the database container and role in the service file. Install `retention.sql` as root with mode 0600 under `/opt/umami/melolist/` and both units under `/etc/systemd/system/` with mode 0644. Run as root on the analytics host.

```sh
systemctl daemon-reload
systemctl start melolist-umami-retention.service
systemctl enable --now melolist-umami-retention.timer
systemctl list-timers melolist-umami-retention.timer
journalctl -u melolist-umami-retention.service -n 25
```

A failed run rolls back and the unit retries. Check the journal, fix the failure, then start the service again. Disabling the timer stops future runs. Committed monthly counts cannot reconstruct old events.

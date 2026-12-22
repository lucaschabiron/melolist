import { expect, test } from "bun:test";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { importCatalog, localDatabase, sample } from "./index";

test("reject non-local targets and connection overrides", () => {
    expect(() => localDatabase("postgres://example.org/db")).toThrow();
    expect(() =>
        localDatabase("postgres://localhost/db?host=example.org"),
    ).toThrow();
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
    "official editions, repeat imports, user data and rollback",
    async () => {
        const client = new Client({
            connectionString: localDatabase(process.env.TEST_DATABASE_URL),
        });
        const dir = await mkdtemp(join(tmpdir(), "melolist-"));
        await client.connect();
        try {
            // Shadow the migrated tables for this connection, including across importer commits.
            for (const name of [
                "catalog_import",
                "catalog_bootleg_group",
                "recording",
                "catalog_identifier",
                "artist",
                "release_group",
                "release",
                "release_medium",
                "release_track",
                "user_library_item",
                "user_track_rating",
            ]) {
                await client.query(
                    `CREATE TEMP TABLE ${name} (LIKE public.${name} INCLUDING ALL)`,
                );
            }
            await client.query(`
            -- LIKE does not copy triggers. Exercise the real ingestion bridge
            -- against this connection's isolated recording and identifier tables.
            CREATE TRIGGER track_identity BEFORE INSERT ON release_track FOR EACH ROW EXECUTE FUNCTION catalog_track_identity();
            CREATE TRIGGER rating_identity BEFORE INSERT ON user_track_rating FOR EACH ROW EXECUTE FUNCTION catalog_rating_identity();
            ALTER TABLE release_track ADD FOREIGN KEY (medium_id) REFERENCES release_medium ON DELETE CASCADE;
            ALTER TABLE user_library_item ADD FOREIGN KEY (release_group_id) REFERENCES release_group ON DELETE CASCADE;
        `);
            const read = async (sql: string) => (await client.query(sql)).rows;
            await cp(sample, dir, { recursive: true });
            const editions = join(dir, "release");
            const mixed = await Bun.file(editions).text();
            const bootlegs = () =>
                read("SELECT mbid,bootleg_only FROM catalog_bootleg_group");
            const mbid = "00000000-0000-4000-8000-000000000100";
            await Bun.write(
                editions,
                mixed.replace("\t100\t1\t", "\t100\t2\t"),
            );
            await importCatalog(client, dir, "unofficial");
            expect(await bootlegs()).toEqual([{ mbid, bootleg_only: true }]);
            expect(await read("SELECT id FROM release")).toEqual([]);

            for (const [status, name] of [
                [3, "promotion"],
                [4, "cancelled"],
                [5, "pseudo-release"],
            ] as const) {
                await Bun.write(
                    editions,
                    mixed.replace("\t100\t1\t", "\t100\t" + status + "\t"),
                );
                await importCatalog(client, dir, name);
                expect(await bootlegs()).toEqual([
                    { mbid, bootleg_only: true },
                ]);
            }

            await importCatalog(client, sample, "sample");
            expect(await bootlegs()).toEqual([{ mbid, bootleg_only: false }]);
            expect(
                await read(`SELECT primary_artist_credit, release_type, first_release_date::text, release_date::text, country
            FROM release_group g JOIN release r ON r.release_group_id=g.id`),
            ).toEqual([
                {
                    primary_artist_credit:
                        "Paper Kites Demo & Glass Harbor Demo",
                    release_type: "live",
                    first_release_date: "2024-04-01",
                    release_date: "2024-04-10",
                    country: "FR",
                },
            ]);
            await client.query(`
            INSERT INTO user_library_item (user_id, release_group_id, rating) SELECT 'a', id, 85 FROM release_group;
            INSERT INTO user_track_rating (user_id, recording_mbid, rating)
              SELECT 'a', recording_mbid, 90 FROM release_track WHERE position=1;
        `);
            const snapshot = () =>
                read(`SELECT a.id AS artist, g.id AS album, r.id AS edition, m.id AS disc, t.id, t.title, t.recording_id
            FROM artist a JOIN release_group g ON g.artist_id=a.id JOIN release r ON r.release_group_id=g.id
            JOIN release_medium m ON m.release_id=r.id JOIN release_track t ON t.medium_id=m.id ORDER BY t.position`);
            const initial = await snapshot();
            expect(initial).toHaveLength(2);
            await importCatalog(client, sample, "sample");
            expect(await snapshot()).toEqual(initial);

            const tracks = join(dir, "track");
            const updated = (await Bun.file(tracks).text()).replace(
                "Shallows",
                "Revised",
            );
            await Bun.write(editions, mixed.split("\n")[0] + "\n");
            await Bun.write(tracks, updated);
            await importCatalog(client, dir, "edited");
            expect(await bootlegs()).toEqual([]);
            const edited = await snapshot();
            expect(edited[0].title).toBe("Revised");
            expect(edited[0].recording_id).toBe(initial[0].recording_id);
            expect(edited[0].edition).toBe(initial[0].edition);
            expect(
                await read(`SELECT l.rating, u.rating AS track FROM user_library_item l
            JOIN release r ON r.release_group_id=l.release_group_id JOIN release_medium m ON m.release_id=r.id
            JOIN release_track t ON t.medium_id=m.id JOIN user_track_rating u ON u.recording_id=t.recording_id`),
            ).toEqual([{ rating: 85, track: 90 }]);

            await Bun.write(editions, mixed);
            await Bun.write(tracks, "");
            await expect(importCatalog(client, dir, "partial")).rejects.toThrow(
                "Incomplete",
            );
            expect(await snapshot()).toEqual(edited);
            expect(await bootlegs()).toEqual([]);
            expect(
                await read(
                    "SELECT status FROM catalog_import WHERE export_id='partial'",
                ),
            ).toEqual([{ status: "failed" }]);
        } finally {
            await client.end();
            await rm(dir, { recursive: true, force: true });
        }
    },
);

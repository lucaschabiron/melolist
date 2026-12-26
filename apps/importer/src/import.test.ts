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
                "catalog_album_credit",
                "catalog_album_evidence",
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

            await Bun.write(editions, mixed);
            const secondary = join(dir, "release_group_secondary_type");
            const originalType = await Bun.file(secondary).text();
            await Bun.write(
                secondary,
                originalType.replace("Live", "Soundtrack"),
            );
            await importCatalog(client, dir, "soundtrack-ep");
            expect(
                await read(
                    "SELECT release_type,secondary_types FROM release_group",
                ),
            ).toEqual([
                { release_type: "ep", secondary_types: ["Soundtrack"] },
            ]);
            await Bun.write(secondary, originalType);
            await Bun.write(
                editions,
                mixed.replace(/\t100\t[12]\t/g, "\t100\t3\t"),
            );
            await importCatalog(client, dir, "only-promotions");
            expect(
                await read(
                    "SELECT mbid,promotion_only FROM catalog_album_evidence",
                ),
            ).toEqual([{ mbid, promotion_only: true }]);
            await Bun.write(editions, mixed);
            await importCatalog(client, sample, "sample");
            expect(
                await read("SELECT mbid FROM catalog_album_evidence"),
            ).toEqual([]);
            expect(await bootlegs()).toEqual([{ mbid, bootleg_only: false }]);
            const shared = () =>
                read(
                    "SELECT group_mbid,artists,presenter FROM catalog_album_credit",
                );
            const artists = [
                "00000000-0000-4000-8000-000000000001",
                "00000000-0000-4000-8000-000000000002",
            ];
            const joint = [{ group_mbid: mbid, artists, presenter: null }];
            expect(await shared()).toEqual(joint);
            const creditFile = join(dir, "artist_credit_name");
            const credit = await Bun.file(creditFile).text();
            await Bun.write(creditFile, credit.replace("&", "feat."));
            await Bun.write(editions, mixed);
            await importCatalog(client, dir, "featured");
            expect(await shared()).toEqual([]);
            await Bun.write(creditFile, credit.replace("&", "presents"));
            await importCatalog(client, dir, "presented");
            expect(await shared()).toEqual([
                { group_mbid: mbid, artists, presenter: artists[0] },
            ]);
            await importCatalog(client, sample, "joint");
            expect(await shared()).toEqual(joint);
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
            // Two independent imports of the same official pressing can
            // use different group and track IDs. Never join on title alone.
            const copyRow = async (
                file: string,
                transform: (s: string) => string,
            ) => {
                const source = await Bun.file(join(sample, file)).text();
                await Bun.write(join(dir, file), source + transform(source));
            };
            await copyRow("release_group", (s) => s.replaceAll("100", "101"));
            await Bun.write(
                join(dir, "release_group_primary_type"),
                (
                    await Bun.file(
                        join(sample, "release_group_primary_type"),
                    ).text()
                ).replace("EP", "Album"),
            );
            await copyRow("release_group_meta", (s) => s.replace("100", "101"));
            const barcode = "1234567890128";
            const pressing = mixed.split("\n")[0]!.split("\t");
            pressing[9] = barcode;
            const another = [...pressing];
            another[0] = "202";
            another[1] = crypto.randomUUID();
            another[4] = "101";
            const publish = async () => {
                await Bun.write(
                    editions,
                    pressing.join("\t") + "\n" + another.join("\t") + "\n",
                );
                await importCatalog(client, dir, "duplicates");
                return read(
                    "SELECT duplicate_key,count(*)::int AS copies FROM catalog_album_evidence WHERE duplicate_key IS NOT NULL GROUP BY duplicate_key",
                );
            };
            await copyRow("medium", (s) =>
                s.replaceAll("300", "301").replace("\t200\t", "\t202\t"),
            );
            await copyRow("track", (s) =>
                s
                    .replaceAll("501", "601")
                    .replaceAll("502", "602")
                    .replaceAll("\t300\t", "\t301\t")
                    .replace("180000", "180001"),
            );
            expect(await publish()).toEqual([
                { duplicate_key: mbid, copies: 2 },
            ]);
            expect(await read("SELECT rating FROM user_library_item")).toEqual([
                { rating: 85 },
            ]);
            another[9] = "1234567890135";
            expect(await publish()).toEqual([]);
            another[9] = barcode;
            const original = await Bun.file(tracks).text();
            await Bun.write(tracks, original.replace("180001", "190000"));
            expect(await publish()).toEqual([]);
            await Bun.write(
                tracks,
                original.replace("Signal Lights", "Different"),
            );
            expect(await publish()).toEqual([]);
        } finally {
            await client.end();
            await rm(dir, { recursive: true, force: true });
        }
    },
);

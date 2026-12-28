import { test, expect } from "bun:test";
import { db, sql } from "@melolist/db";
import { albumDuelStatus, getBoard, published, saveCommand } from "./store";

const url = process.env.TEST_DATABASE_URL;
const isolated =
    !!url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

test.skipIf(!isolated)(
    "listened editions, unique recordings, concurrent votes and opt-in publication",
    async () => {
        const id = crypto.randomUUID(),
            extra = crypto.randomUUID(),
            archived = crypto.randomUUID(),
            wanted = crypto.randomUUID(),
            mbid = crypto.randomUUID();
        let ids: string[] = [];
        try {
            await db.execute(sql`INSERT INTO "user"(id,name,email,email_verified,created_at,updated_at)
            VALUES(${id},'Test',${id + "@example.test"},true,now(),now())`);
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${id},'Example')`,
            );
            await db.execute(sql`INSERT INTO release_group(id,artist_id,title,primary_artist_credit)
 VALUES (${id},${id},'Album','Example'),(${extra},${id},'No tracks','Example'),
 (${archived},${id},'Archived','Example'),(${wanted},${id},'Later','Example')`);
            await db.execute(sql`INSERT INTO user_library_item(user_id,release_group_id,heard,archived)
 VALUES (${id},${id},true,false),(${id},${extra},true,false),(${id},${archived},true,true),(${id},${wanted},false,false)`);
            await db.execute(sql`INSERT INTO release(id,release_group_id,title,release_date)
 VALUES (${id},${id},'Standard','2000-01-01'),(${extra},${id},'Deluxe','2001-01-01')`);
            await db.execute(
                sql`INSERT INTO release_medium(id,release_id,position) VALUES (${id},${id},1),(${extra},${extra},1)`,
            );
            const recordings = await db.execute<{
                recording_id: string;
                id: string;
            }>(sql`INSERT INTO release_track(medium_id,position,recording_mbid,title)
 VALUES (${id},1,${mbid},'First'),(${id},2,${mbid},'Remaster'),(${id},3,NULL,'Live'),
 (${extra},1,NULL,'Bonus'),(${extra},2,NULL,'Outtake') RETURNING recording_id,id`);
            ids = recordings.rows.map((r) => r.recording_id);
            await db.execute(
                sql`INSERT INTO user_track_rating(user_id,recording_id,rating) VALUES(${id},${ids[3]!},0)`,
            );
            expect(
                (await getBoard(id, "albums")).entries
                    .map((e) => e.title)
                    .sort(),
            ).toEqual(["Album", "No tracks"]);
            expect(await albumDuelStatus(id)).toEqual({
                eligible: true,
                first: true,
            });
            await saveCommand(id, "albums", 0, {
                action: "move",
                itemId: id,
                position: 1,
            });
            expect((await albumDuelStatus(id)).eligible).toBeFalse();
            await saveCommand(id, "albums", 1, {
                action: "release",
                itemId: id,
            });
            await saveCommand(id, "albums", 2, {
                action: "win",
                itemId: id,
                otherId: extra,
            });
            expect(await albumDuelStatus(id)).toEqual({
                eligible: true,
                first: false,
            });
            await saveCommand(id, "albums", 3, { action: "undo" });
            expect((await albumDuelStatus(id)).first).toBeTrue();
            const tracks = await getBoard(id, "tracks");
            expect(tracks.pending).toBe(1);
            // The chosen appearance (including a rated bonus track) travels
            // with its recording even when several tracks share that ID.
            for (const index of [0, 2, 3]) {
                const row = tracks.entries.find((r) => r.id === ids[index]);
                expect(row?.trackId).toBe(recordings.rows[index]!.id);
            }
            expect(tracks.entries.map((e) => e.title).sort()).toEqual([
                "Bonus",
                "First",
                "Live",
            ]);
            expect(await published(id)).toEqual({});
            const vote = () =>
                saveCommand(id, "tracks", 0, {
                    action: "win",
                    itemId: ids[3]!,
                    otherId: ids[0]!,
                });
            expect(
                (await Promise.all([vote(), vote()])).filter(Boolean),
            ).toHaveLength(1);
            expect(
                await saveCommand(id, "tracks", 1, {
                    action: "move",
                    itemId: ids[4]!,
                    position: 1,
                }),
            ).toBeNull();
            expect(
                await saveCommand(id, "tracks", 1, {
                    action: "share",
                    limit: 11,
                }),
            ).toBeNull();
            expect(
                await saveCommand(id, "tracks", 1, {
                    action: "share",
                    limit: 10,
                }),
            ).toEqual({ revision: 2 });
            const shared = await published(id);
            expect(shared.albums).toBeUndefined();
            expect(shared.tracks).toHaveLength(3);
            expect(shared.tracks![0]).not.toHaveProperty("rating");
            expect(shared.tracks![0]).not.toHaveProperty("score");
            await saveCommand(id, "tracks", 2, { action: "undo" });
            const after = await getBoard(id, "tracks");
            expect(after.history).toEqual([]);
            expect(after.shareLimit).toBe(10);
            expect(after.entries).toEqual(tracks.entries);
            await saveCommand(id, "tracks", after.revision, {
                action: "share",
                limit: 0,
            });
            expect(await published(id)).toEqual({});
        } finally {
            await db.execute(sql`DELETE FROM "user" WHERE id=${id}`);
            await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
            if (ids.length)
                await db.execute(
                    sql`DELETE FROM recording WHERE id IN (${sql.join(
                        ids.map((r) => sql`${r}`),
                        sql`, `,
                    )})`,
                );
        }
    },
);

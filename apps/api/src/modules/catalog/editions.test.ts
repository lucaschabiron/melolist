import { albumEditions } from "./editions";
import { test, expect } from "bun:test";
import { db, sql } from "@melolist/db";
import { publicPage } from "./public";
import { getBoard } from "../rankings/store";
const url = process.env.TEST_DATABASE_URL;
const isolated =
    !!url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

test.skipIf(!isolated)(
    "album pages and Rankings choose the same edition on a release date tie",
    async () => {
        const id = crypto.randomUUID();
        const [b, a] = [crypto.randomUUID(), crypto.randomUUID()].sort() as [
            string,
            string,
        ];
        const empty = crypto.randomUUID();
        try {
            await db.execute(sql`INSERT INTO "user"(id,name,email,email_verified,created_at,updated_at)
            VALUES(${id},'Listener',${id + "@example.test"},true,now(),now())`);
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${id},'Artist')`,
            );
            await db.execute(sql`INSERT INTO release_group(id,artist_id,title,primary_artist_credit)
            VALUES(${id},${id},'Album','Artist')`);
            await db.execute(
                sql`INSERT INTO user_library_item(user_id,release_group_id,heard) VALUES(${id},${id},true)`,
            );
            await db.execute(sql`INSERT INTO release(id,release_group_id,title,status,release_date)
            VALUES (${b},${id},'B','official','2020-05-01'),(${a},${id},'A','official','2020-05-01'),
                   (${empty},${id},'Earlier','official','2018-01-01')`);
            await db.execute(
                sql`INSERT INTO release_medium(id,release_id,position) VALUES (${b},${b},1),(${a},${a},1)`,
            );
            await db.execute(
                sql`INSERT INTO recording(id,title) VALUES (${a},'Track A'),(${b},'Track B')`,
            );
            await db.execute(sql`INSERT INTO release_track(medium_id,position,recording_id,title)
            VALUES(${a},1,${a},'Track A'),(${b},1,${b},'Track B')`);
            const album = await publicPage("album", id);
            expect(album).toMatchObject({
                tracks: [{ id: a, title: "Track A" }],
            });
            expect(
                (await getBoard(id, "tracks")).entries.map((t) => t.id),
            ).toEqual([a]);
            expect((await albumEditions(id)).choice?.id).toBe(a);
            expect((await albumEditions(id, b)).choice?.id).toBe(b);
            expect((await albumEditions(id, empty)).choice?.trackCount).toBe(0);
            expect(
                (await albumEditions(id, crypto.randomUUID())).choice,
            ).toBeUndefined();
            await db.execute(
                sql`UPDATE release SET release_date=NULL WHERE id=${a}`,
            );
            expect((await albumEditions(id)).choice?.id).toBe(b);
            expect(await publicPage("album", id)).toMatchObject({
                tracks: [{ id: b }],
            });
            expect(
                (await getBoard(id, "tracks")).entries.map((t) => t.id),
            ).toEqual([b]);
        } finally {
            await db.execute(sql`DELETE FROM "user" WHERE id=${id}`);
            await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
            await db.execute(
                sql`DELETE FROM recording WHERE id IN (${a},${b})`,
            );
        }
    },
);

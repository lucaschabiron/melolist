import { test, expect } from "bun:test";
import { db, sql } from "@melolist/db";
import { albumSequence } from "./sequence";
import { recordingRating } from "../user/ratings";
import {
    localArtist,
    localAlbum,
    resolveExternalId,
    resolveRecording,
} from "./identity";

const url = process.env.TEST_DATABASE_URL;
const isolated =
    !!url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

test.skipIf(!isolated)(
    "native catalog identities, aliases and provider namespaces",
    async () => {
        const [artist, album, mbid, other, edition] = Array.from(
            { length: 5 },
            () => crypto.randomUUID(),
        ) as [string, string, string, string, string];
        try {
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${artist},'Example')`,
            );
            await db.execute(sql`INSERT INTO release_group(id,artist_id,title,primary_artist_credit,musicbrainz_id)
        VALUES (${album},${artist},'Example','Example',${mbid}),(${other},${artist},'Native','Example',NULL)`);
            await db.execute(
                sql`INSERT INTO "release"(id,release_group_id,title) VALUES (${edition},${other},'Native')`,
            );
            await db.execute(sql`INSERT INTO catalog_identifier(provider,kind,external_id,album_id)
          VALUES ('local','album',${"library/" + artist},${other}), ('second','album',${"library/" + artist},${album})`);
            expect((await localArtist(artist))?.id).toBe(artist);
            expect((await localAlbum(other))?.id).toBe(other);
            expect((await localAlbum(mbid))?.id).toBe(album);
            expect(
                await resolveExternalId("album", "local", "library/" + artist),
            ).toBe(other);
            expect(
                await resolveExternalId("album", "second", "library/" + artist),
            ).toBe(album);
            expect(
                await resolveExternalId("artist", "local", "library/" + artist),
            ).toBeNull();
        } finally {
            await db.execute(sql`DELETE FROM artist WHERE id=${artist}`);
        }
    },
);

test.skipIf(!isolated)(
    "edition replacement preserves ratings, distinct performances and unlinked tracks",
    async () => {
        const uid = crypto.randomUUID(),
            mbid = crypto.randomUUID(),
            live = crypto.randomUUID();
        let ids: string[] = [];
        try {
            await db.execute(sql`INSERT INTO "user"(id,name,email,email_verified,created_at,updated_at)
            VALUES(${uid},'Test',${uid + "@example.test"},true,now(),now())`);
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${uid},'Example')`,
            );
            await db.execute(sql`INSERT INTO release_group(id,artist_id,title,primary_artist_credit)
            VALUES(${uid},${uid},'Test','Example')`);
            await db.execute(
                sql`INSERT INTO "release"(id,release_group_id,title) VALUES (${uid},${uid},'Test')`,
            );
            const addDisc = () =>
                db.execute(
                    sql`INSERT INTO release_medium(id,release_id,position) VALUES (${uid},${uid},1)`,
                );
            await addDisc();
            const result = await db.execute<{
                recording_id: string;
            }>(sql`INSERT INTO release_track(medium_id,position,recording_mbid,title)
            VALUES (${uid},1,${mbid},'One'),(${uid},2,${mbid},'One (remaster)'),(${uid},3,${live},'One'),(${uid},4,NULL,'One') RETURNING recording_id`);
            ids = result.rows.map((r) => r.recording_id);
            expect(new Set(ids).size).toBe(3);
            expect(ids[0]).toBe(ids[1]);
            const canonical = (await resolveRecording(mbid))!.id;
            expect((await resolveRecording(canonical))?.id).toBe(canonical);
            await db.execute(
                sql`INSERT INTO user_track_rating(user_id,recording_mbid,rating) VALUES(${uid},${mbid},0)`,
            );
            const sequence = await albumSequence(uid, canonical);
            expect(sequence.map((t) => t.position)).toEqual([1, 2, 3]);
            expect(sequence[0]).toMatchObject({
                total: 4,
                current: true,
                id: canonical,
            });
            const repeated = await albumSequence(
                uid,
                canonical,
                sequence[1]!.trackId,
            );
            expect(repeated.map((t) => t.current)).toEqual([
                false,
                true,
                false,
                false,
            ]);
            expect(
                await albumSequence(uid, canonical, sequence[2]!.trackId),
            ).toEqual([]);
            const byAlias = (await recordingRating(uid, mbid))!;
            const byId = (await recordingRating(uid, canonical))!;
            expect(await byAlias.read()).toBe(0);
            expect(await byId.read()).toBe(0);
            const other = (await recordingRating(
                crypto.randomUUID(),
                canonical,
            ))!;
            expect(await other.read()).toBeNull();
            await other.clear();
            expect(await (await recordingRating(uid, live))!.read()).toBeNull();
            expect(await recordingRating(uid, crypto.randomUUID())).toBeNull();
            await db.execute(sql`DELETE FROM release_medium WHERE id=${uid}`);
            expect((await resolveRecording(mbid))?.id).toBe(canonical);
            await addDisc();
            const replaced =
                await db.execute(sql`INSERT INTO release_track(medium_id,position,recording_mbid,title)
            VALUES (${uid},1,${mbid},'Renamed') RETURNING recording_id`);
            expect(replaced.rows[0]?.recording_id).toBe(canonical);
            expect(await byId.read()).toBe(0);
            expect(await byAlias.save(9.5)).toMatchObject({
                recordingId: canonical,
                recordingMbid: mbid,
                rating: 9.5,
            });
            expect(
                (
                    await db.execute(
                        sql`SELECT recording_mbid,rating FROM user_track_rating WHERE user_id=${uid}`,
                    )
                ).rows,
            ).toEqual([{ recording_mbid: mbid, rating: 95 }]);
            expect(await byId.save(10.1)).toBeNull();
            expect(await byId.read()).toBe(9.5);
            await byId.clear();
            expect(await byAlias.read()).toBeNull();
            expect((await byId.save(0))?.rating).toBe(0);
            expect(await byAlias.read()).toBe(0);
            await byAlias.clear();
            expect(await byId.read()).toBeNull();
        } finally {
            await db.execute(sql`DELETE FROM "user" WHERE id=${uid}`);
            await db.execute(sql`DELETE FROM artist WHERE id=${uid}`);
            if (ids.length)
                await db.execute(
                    sql`DELETE FROM recording WHERE id IN (${sql.join(
                        ids.map((id) => sql`${id}`),
                        sql`, `,
                    )})`,
                );
        }
    },
);

test.skipIf(!isolated)(
    "local-only search finds an album with no provider and never hydrates missing IDs",
    async () => {
        const { resolveAlbum, searchSnapshot } = await import("./hybrid");
        const { searchCatalog } = await import("./search");
        const previous = process.env.CATALOG_LOCAL_ONLY;
        const id = crypto.randomUUID();
        const term = "native" + id.slice(0, 8);
        try {
            process.env.CATALOG_LOCAL_ONLY = "true";
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES(${id},${term})`,
            );
            await db.execute(sql`INSERT INTO release_group (id,artist_id,title,primary_artist_credit)
            VALUES (${id},${id},${term},${term})`);
            expect(await searchSnapshot(term)).toBeNull();
            const results = await searchCatalog(term);
            expect(results.artists[0]?.id).toBe(id);
            expect(results.releaseGroups[0]?.id).toBe(id);
            expect(results.meta.releaseGroups.usedRemoteFallback).toBe(false);
            expect((await resolveAlbum(id))?.id).toBe(id);
            expect(await resolveAlbum(crypto.randomUUID())).toBeUndefined();
        } finally {
            if (previous === undefined) delete process.env.CATALOG_LOCAL_ONLY;
            else process.env.CATALOG_LOCAL_ONLY = previous;
            await db.execute(sql`DELETE FROM artist WHERE id=${id}`);
        }
    },
);

test.skipIf(!isolated)(
    "interactive search suggests catalogue titles only after a miss",
    async () => {
        const { searchCatalog, searchCatalogReleaseGroups } =
            await import("./search");
        const { publicPage } = await import("./public");
        const artist = crypto.randomUUID();
        const album = crypto.randomUUID();
        try {
            await db.execute(
                sql`INSERT INTO artist(id,name) VALUES (${artist},'Various Artists')`,
            );
            await db.execute(sql`INSERT INTO release_group (id,artist_id,title,primary_artist_credit)
                VALUES (${album},${artist},'EVANGELION FINALLY','Various Artists'),
                (${artist},${artist},'Evangelion','Behemoth')`);
            const query = "evangelion family";
            const result = await searchCatalog(query, false);
            expect(result.query).toBe(query);
            expect(result.suggestion).toBe("EVANGELION FINALLY");
            expect(result.topResults?.[0]).toEqual({
                kind: "album",
                id: album,
            });
            expect(result.releaseGroups[0]?.id).toBe(album);
            expect(await publicPage("discover", query)).toMatchObject({
                suggestion: "EVANGELION FINALLY",
            });
            expect(
                (await searchCatalogReleaseGroups(query)).releaseGroups,
            ).toEqual([]);
            expect(
                (await searchCatalog("evangelion unknown", false)).suggestion,
            ).toBe("evangelion");
            for (const q of [
                "zzzzzz xxxxxx",
                "@evangelion family",
                "evangelion finally",
            ]) {
                expect(
                    (await searchCatalog(q, false)).suggestion,
                ).toBeUndefined();
            }
            await db.execute(
                sql`UPDATE release_group SET title='Evangelion Family' WHERE id=${artist}`,
            );
            const exact = await searchCatalog(query, false);
            expect(exact.suggestion).toBeUndefined();
            expect(exact.topResults?.[0]?.id).toBe(artist);
        } finally {
            await db.execute(sql`DELETE FROM artist WHERE id=${artist}`);
        }
    },
);

import { expect, test } from "bun:test";
import {
    artist,
    db,
    eq,
    musicList,
    musicListItem,
    releaseGroup,
    user,
} from "@melolist/db";
import { publicPage } from "../catalog/public";
import { orderList, removeFromList } from "./lists";
import { updateProfile } from "./social";

const url = process.env.TEST_DATABASE_URL;
const isolated =
    url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

test.skipIf(!isolated)(
    "list ordering is owner-only and transitions are published only between adjacent records",
    async () => {
        const id = crypto.randomUUID();
        const list = crypto.randomUUID();
        const ids = Array.from({ length: 3 }, () => crypto.randomUUID());
        const steps = ids.map((mbid, i) => ({
            mbid,
            transition: ["", "Follow the bass.", "Now the strings."][i]!,
        }));
        const read = () => publicPage("list", list);
        await db.insert(user).values({
            id,
            username: "trail" + id.slice(0, 8),
            name: "Test listener",
            email: id + "@example.test",
            emailVerified: true,
        });
        try {
            await db.insert(artist).values({ id, name: id });
            await db.insert(releaseGroup).values(
                ids.map((album) => ({
                    id: album,
                    artistId: id,
                    title: album,
                    primaryArtistCredit: id,
                })),
            );
            await db
                .insert(musicList)
                .values({ id: list, userId: id, name: "A trail" });
            await db.insert(musicListItem).values(
                ids.map((album, i) => ({
                    listId: list,
                    releaseGroupId: album,
                    added: new Date(2026, 1, i + 1),
                })),
            );
            expect(await orderList("other", list, steps)).toBe("missing");
            expect(await orderList(id, list, steps.slice(0, 2))).toBe(
                "changed",
            );
            expect(
                await orderList(id, list, [steps[0]!, steps[0]!, steps[2]!]),
            ).toBe("invalid");
            expect(await orderList(id, list, steps.slice().reverse())).toBe(
                "invalid",
            );
            await db
                .update(musicList)
                .set({ published: true })
                .where(eq(musicList.id, list));
            expect(await read()).toMatchObject({
                albums: ids
                    .slice()
                    .reverse()
                    .map((id) => ({ id, transition: null })),
            });
            await db
                .update(musicList)
                .set({ published: false })
                .where(eq(musicList.id, list));
            expect(await orderList(id, list, steps)).toBe("saved");
            expect(await read()).toBeNull();
            await db
                .update(musicList)
                .set({ published: true })
                .where(eq(musicList.id, list));
            expect(await read()).toMatchObject({
                albums: steps.map((s) => ({
                    id: s.mbid,
                    transition: s.transition || null,
                })),
            });
            await removeFromList(list, ids[1]!);
            expect(await read()).toMatchObject({
                albums: [
                    { id: ids[0], transition: null },
                    { id: ids[2], transition: null },
                ],
            });
            expect(await orderList(id, list, steps)).toBe("changed");
            await updateProfile(id, { isPrivate: true });
            expect(await read()).toBeNull();
        } finally {
            await db.delete(user).where(eq(user.id, id));
            await db.delete(releaseGroup).where(eq(releaseGroup.artistId, id));
            await db.delete(artist).where(eq(artist.id, id));
        }
    },
);

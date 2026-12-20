import { test, expect } from "bun:test";
import {
    db,
    user,
    userProfileTable,
    userFollow,
    account,
    artist,
    releaseGroup,
    userLibraryItem,
    eq,
    inArray,
} from "@melolist/db";
import { auth } from "../../lib/auth";
import { userController } from "./index";

const url = process.env.TEST_DATABASE_URL;
const isolated =
    !!url &&
    url === process.env.DATABASE_URL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

async function login(id: string) {
    const password = crypto.randomUUID();
    const context = await auth.$context;
    await db.insert(account).values({
        id,
        userId: id,
        accountId: id,
        providerId: "credential",
        password: await context.password.hash(password),
    });
    const response = await auth.api.signInEmail({
        body: { email: id + "@example.test", password },
        asResponse: true,
    });
    return response.headers.get("set-cookie")!.split(";")[0]!;
}

test.skipIf(!isolated)(
    "profile reads enforce pending, approved, removed and owner access at the HTTP route",
    async () => {
        const suffix = crypto.randomUUID().slice(0, 8),
            owner = "owner" + suffix,
            viewer = "friend" + suffix;
        const album = crypto.randomUUID();
        const sections = [
            "library/summary",
            "library",
            "ratings",
            "reviews",
            "tracks",
            "activity",
        ];
        const shared = "shared?sort=closest&page=0";
        const date = new Date("2026-01-01");
        try {
            await db.insert(user).values(
                [viewer, owner].map((id) => ({
                    id,
                    username: id,
                    email: id + "@example.test",
                    name: "Listener",
                    emailVerified: true,
                })),
            );
            await db.insert(artist).values({ id: album, name: "Test" });
            await db.insert(releaseGroup).values({
                id: album,
                artistId: album,
                title: "Example",
                primaryArtistCredit: "Test",
            });
            await db.insert(userLibraryItem).values(
                [owner, viewer].map((userId) => ({
                    userId,
                    releaseGroupId: album,
                    heard: true,
                    owned: true,
                    rating: 80,
                    listenedAt: date,
                })),
            );
            await db.insert(userProfileTable).values({
                userId: owner,
                bio: "Only visible with access",
                location: "Lyon",
                isPrivate: true,
                pinnedAlbumIds: [album],
            });
            const visitor = await login(viewer),
                self = await login(owner);
            async function read(
                section: string,
                expected = 200,
                cookie = visitor,
            ) {
                const response = await userController.handle(
                    new Request(
                        "http://localhost/users/" +
                            owner +
                            (section ? "/" + section : ""),
                        { headers: { cookie } },
                    ),
                );
                expect(response.status).toBe(expected);
                expect(response.headers.get("cache-control")).toContain(
                    "no-store",
                );
                return response.json();
            }
            async function locked(pending: boolean) {
                expect(await read("")).toMatchObject({
                    requested: pending,
                    privateProfile: true,
                    bio: null,
                    location: null,
                    shared: null,
                    social: null,
                    pinnedReleaseGroups: [],
                    shelf: [],
                });
                for (const section of sections)
                    expect(await read(section)).toEqual({
                        privateProfile: true,
                        message: "Private profile",
                    });
                for (const section of [
                    shared,
                    "connections/followers",
                    "rankings",
                ])
                    await read(section, 404);
            }
            await db.insert(userFollow).values({
                followerId: viewer,
                followingId: owner,
                pending: true,
            });
            await locked(true);
            expect(await read("", 200, self)).toMatchObject({
                isOwnProfile: true,
                privateProfile: false,
                requests: 1,
                location: "Lyon",
            });
            await read(shared, 404, self);
            await read("connections/requests", 200, self);
            await db
                .update(userFollow)
                .set({ pending: false })
                .where(eq(userFollow.followerId, viewer));
            expect(await read("")).toMatchObject({
                privateProfile: false,
                location: "Lyon",
                shared: { total: 1 },
            });
            expect(await read(shared)).toMatchObject({ total: 1 });
            for (const section of sections)
                expect(await read(section)).toMatchObject({
                    privateProfile: false,
                });
            for (const section of ["library", "ratings"]) {
                expect((await read(section)).items[0]).toMatchObject({
                    owned: false,
                    listenedAt: null,
                });
                expect((await read(section, 200, self)).items[0]).toMatchObject(
                    { owned: true, listenedAt: date.toISOString() },
                );
            }
            await read("connections/requests", 404);
            await read("connections/followers");
            await read("rankings");
            await db
                .delete(userFollow)
                .where(eq(userFollow.followerId, viewer));
            await locked(false);
            await db
                .update(userProfileTable)
                .set({ isPrivate: false })
                .where(eq(userProfileTable.userId, owner));
            expect(await read(shared)).toMatchObject({ total: 1 });
            await db
                .update(user)
                .set({ emailVerified: false })
                .where(eq(user.id, owner));
            for (const section of [
                "",
                ...sections,
                shared,
                "connections/followers",
                "rankings",
            ])
                await read(section, 404);
        } finally {
            await db.delete(user).where(inArray(user.id, [viewer, owner]));
            await db.delete(artist).where(eq(artist.id, album));
        }
    },
);

import { afterEach, expect, test } from "bun:test";
import { preferredService, resetFetch } from "./listen-fixture";

afterEach(resetFetch);

for (const outcome of ["success", "failure"]) {
    test("Preferred service handles B before A's late " + outcome, async () => {
        const open = preferredService();
        const finishA = open("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "Record A");
        const finishB = open("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "Record B");

        expect(await finishB(Response.json({ apple: "222" }))).toBe(
            "https://music.apple.com/album/222",
        );
        const success = outcome === "success";
        const destination = await finishA(
            success
                ? Response.json({ apple: "111" })
                : new Response(null, { status: 503 }),
        );
        expect(destination).toBe(
            success
                ? "https://music.apple.com/album/111"
                : "https://music.apple.com/search?term=Record%20A",
        );
    });
}

import { describe, expect, test } from "bun:test";
import { createJourney } from "./audience";

describe("private catalog report", () => {
    const id = "550e8400-e29b-41d4-a716-446655440000";
    const view = {
        type: "event",
        tag: "standard",
        url: "/track",
        referrer: "https://private.invalid",
    } as const;

    test("extracts only catalog references and fixed steps, in send order", () => {
        const next = createJourney();
        const first = next(view, "/track/never-share~" + id + "?q=hidden")!;
        expect(first).toEqual({
            visit: expect.any(String),
            position: 1,
            step: "/track",
            item: id,
            tag: "standard",
        });
        expect(next({ ...view, url: "/profile" }, "/listener/secret")).toEqual({
            visit: first.visit,
            position: 2,
            step: "/profile",
            tag: "standard",
        });
        expect(
            next({ type: "identify", data: { member: "yes" } }),
        ).toBeUndefined();
        expect(next(view, "/track/invalid")).toBeUndefined();
        expect(next({ ...view, url: "/album" }, "/albums/" + id)).toMatchObject(
            { position: 3, item: id },
        );
        expect(
            next({
                ...view,
                name: "search-submitted",
                data: { source: "quick" },
            }),
        ).toEqual({
            visit: first.visit,
            position: 4,
            step: "search-submitted",
            tag: "standard",
        });
    });

    test("starts a new anonymous journey after inactivity or a full document load", () => {
        let now = 0;
        const next = createJourney(() => now);
        const first = next(view, "/tracks/" + id)!;
        now += 30 * 60 * 1000;
        const later = next(view, "/tracks/" + id)!;
        expect(later.visit).not.toBe(first.visit);
        expect(later.position).toBe(1);
        expect(createJourney()(view, "/tracks/" + id)!.visit).not.toBe(
            later.visit,
        );
    });
});

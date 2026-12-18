import { expect, test } from "bun:test";
import { pageGroup, validSample } from "./vitals";
import { VitalsSummary } from "../api/vitals/aggregate";
const sample = {
    page: "artist",
    screen: "small",
    connection: "unknown",
    values: { LCP: 980, CLS: 0.03 },
};
test("Web Vitals exclude identities, raw paths and unexpected dimensions", () => {
    expect(pageGroup("/profile/private.handle")).toBe("profile");
    expect(pageGroup("/connect/mcp")).toBeUndefined();
    expect(pageGroup("/settings")).toBeUndefined();
    expect(validSample(sample)).toBe(true);
    for (const override of [
        { page: "/profile/private" },
        { user: "user" },
        { values: { CLS: -1 } },
        { values: { LCP: Infinity } },
        { values: { name: "text" } },
        { values: { TTFB: 220000 } },
    ])
        expect(validSample({ ...sample, ...override })).toBe(false);
});
test("Only aggregate groups with sufficient samples are reported", () => {
    const s = new VitalsSummary();
    for (const LCP of [3000, 600, 900, 450])
        s.add({ ...sample, values: { LCP } }, 0);
    expect(s.drain(1000000)).toEqual([]);
    s.add({ ...sample, values: { LCP: 1200 } }, 1000001);
    expect(s.drain(1000002)).toEqual([
        {
            page: "artist",
            screen: "small",
            connection: "unknown",
            metric: "LCP",
            count: 5,
            p75: 1200,
        },
    ]);
    expect(s.drain(1000003)).toEqual([]);
});

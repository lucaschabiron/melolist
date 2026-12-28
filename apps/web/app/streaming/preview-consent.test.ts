import { expect, test } from "bun:test";
import { previewDecision, sixMonthsFrom } from "./preview-consent";

test("six calendar months preserve time and clamp to the last day of the month", () => {
    for (const [start, end] of [
        ["2026-12-28", "2027-06-28"],
        ["2026-08-31", "2027-02-28"],
        ["2027-08-31", "2028-02-29"],
        ["2028-02-29", "2028-08-29"],
        ["2026-03-31", "2026-09-30"],
    ] as const) {
        expect(sixMonthsFrom(Date.parse(start + "T23:59:52.478Z"))).toBe(
            Date.parse(end + "T23:59:52.478Z"),
        );
    }
});

test("accepting and refusing expire on the same boundary, independent of reads", () => {
    const savedAt = Date.parse("2026-12-28T15:00:00Z");
    const expires = Date.parse("2027-06-28T15:00:00Z");
    for (const choice of ["allow", "block"] as const) {
        const raw = JSON.stringify({ choice, savedAt });
        expect(previewDecision(raw, savedAt)).toEqual({ choice, expires });
        expect(previewDecision(raw, expires - 1)).toEqual({ choice, expires });
        expect(previewDecision(raw, expires)).toBeNull();
        expect(previewDecision(raw, expires + 1)).toBeNull();
    }
});

test("missing, invalid or future choices never grant consent", () => {
    const now = Date.parse("2026-12-28T15:00:00Z");
    for (const raw of [
        null,
        "",
        "allow",
        "{",
        "null",
        "{}",
        JSON.stringify({ choice: "allow", savedAt: now + 1 }),
        JSON.stringify({ choice: "allow", savedAt: String(now) }),
        JSON.stringify({ choice: "allow", expires: now + 100 }),
        JSON.stringify({ choice: "yes", savedAt: now }),
        JSON.stringify({ choice: true, savedAt: now }),
    ])
        expect(previewDecision(raw, now)).toBeNull();
});

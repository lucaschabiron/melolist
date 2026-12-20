import { expect, test } from "bun:test";
import { displayDate } from "./display-date";

test("Review and activity dates agree on both sides of midnight UTC", () => {
    expect(displayDate("2026-01-01T00:30:00+01:00")).toBe("31 Dec 2025");
    expect(displayDate("2025-12-31T23:45:00-03:00")).toBe("1 Jan 2026");
    expect(displayDate("2026-01-01")).toBe("1 Jan 2026");
});

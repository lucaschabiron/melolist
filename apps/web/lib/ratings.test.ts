import { expect, test } from "bun:test";
import { ratingSummary } from "./ratings";

test("the sample size travels with a displayed average, including zero scores", () => {
    expect(ratingSummary(null, 0)).toBeNull();
    expect(ratingSummary(0, 1)).toBe("One listener rated this 0.0");
    expect(ratingSummary(10, 1)).toBe("One listener rated this 10.0");
    expect(ratingSummary(9, 12)).toBe("9.0 from 12 ratings");
});

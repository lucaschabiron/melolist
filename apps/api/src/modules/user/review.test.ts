import { expect, test } from "bun:test";
import { reviewFields } from "./review";

test("the album, profile and API accept only complete reviews with precise ratings", () => {
    const tags = Array.from({ length: 12 }, (_, i) => String(i));
    for (const rating of [0, 8.8, 10]) {
        expect(reviewFields(rating, "  Great  ", [" a ", "", "a"])).toEqual({
            rating,
            body: "Great",
            tags: ["a"],
        });
    }
    for (const rating of [null, -1, 8.76, 10.1, NaN])
        expect(reviewFields(rating, "Great", [])).toHaveProperty("error");
    expect(reviewFields(8, "   ", [])).toHaveProperty("error");
    expect(reviewFields(8, "Great", tags)).toHaveProperty("tags", tags);
    expect(reviewFields(8, "Great", [...tags, "extra"])).toHaveProperty(
        "error",
    );
});

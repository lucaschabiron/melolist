import { expect, test } from "bun:test";
import { records, featuredQuery, featuredMatch } from "./featured";

test("the shelf opens an exact record and leaves ambiguous searches in Discover", () => {
    const r = records[0]!;
    const album = {
        title: r.title,
        artist: r.artist,
        date: String(r.year) + "-10-10",
    };
    const query = featuredQuery(r);
    expect(featuredMatch([album], r.slug, query)).toBe(album);
    expect(
        featuredMatch([{ ...album, artist: "Someone else" }], r.slug, query),
    ).toBeUndefined();
    expect(
        featuredMatch([{ ...album, date: null }], r.slug, query),
    ).toBeUndefined();
    expect(featuredMatch([album, album], r.slug, query)).toBeUndefined();
    expect(featuredMatch([album], r.slug, "something else")).toBeUndefined();
});

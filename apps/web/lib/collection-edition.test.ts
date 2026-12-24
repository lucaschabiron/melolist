import { expect, test } from "bun:test";
import { displayedEditionId, setCopyEdition } from "./collection-edition";

test("only a unique local ID in this album can be assigned directly", () => {
    const editions = [{ id: "local-1" }, { id: "local-2" }];
    expect(displayedEditionId(editions, "local-2")).toBe("local-2");
    expect(displayedEditionId(editions, "local")).toBeUndefined();
    expect(displayedEditionId(editions, "other-album")).toBeUndefined();
    expect(displayedEditionId(editions, undefined)).toBeUndefined();
    expect(displayedEditionId([{ id: null }], "external")).toBeUndefined();
    expect(
        displayedEditionId([...editions, { id: "local-2" }], "local-2"),
    ).toBeUndefined();
});

test("replacing or clearing one copy preserves other formats and the saved item", () => {
    const saved = { cd: ["a", "b"], vinyl: ["c"] };
    const draft = setCopyEdition(saved, "cd", 1, "a");
    expect(draft).toEqual({ cd: ["a", "a"], vinyl: ["c"] });
    expect(setCopyEdition(draft, "cd", 0, "")).toEqual({
        cd: ["a"],
        vinyl: ["c"],
    });
    expect(saved).toEqual({ cd: ["a", "b"], vinyl: ["c"] });
});

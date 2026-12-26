import { expect, test } from "bun:test";
import { createAnalytics, type Measurement } from "./analytics";

function journey(automated = false) {
    let now = 0;
    const sent: Measurement[] = [];
    const analytics = createAnalytics(
        (message) => sent.push(message),
        automated,
        () => now,
    );
    return {
        sent,
        ...analytics,
        at(time: number) {
            now = time;
        },
    };
}

test("An outbound click marks intent once without recording a listen or a music identifier", () => {
    const { sent, action } = journey();
    action("streaming-clicked", { kind: "track", provider: "spotify" });
    action("streaming-clicked", { kind: "album", provider: "apple" });
    expect(sent).toEqual([
        {
            type: "event",
            url: "/track",
            name: "streaming-clicked",
            data: { kind: "track", provider: "spotify" },
            tag: "standard",
        },
        { type: "identify", data: { engaged: "yes", highIntent: "yes" } },
        {
            type: "event",
            url: "/album",
            name: "streaming-clicked",
            data: { kind: "album", provider: "apple" },
            tag: "standard",
        },
    ]);
});

test("Automation stays in the raw stream but never qualifies for engagement", () => {
    const { sent, action, page, member } = journey(true);
    page("/tracks/private-id?key=secret", null);
    action("login-succeeded");
    member();
    expect(sent).toEqual([
        { type: "event", url: "/track", tag: "automated" },
        {
            type: "event",
            url: "/login",
            name: "login-succeeded",
            tag: "automated",
        },
    ]);
});

test("Only a rapid sequence of measured page changes signals a burst, with a cooldown", () => {
    const { sent, action, page, at } = journey();
    page("/settings", null);
    for (let i = 0; i < 6; i++) {
        at(i * 300);
        page("/album/" + i, "/artist/hidden");
    }
    action("login-clicked");
    at(32000);
    page("/library", "/signup");
    action("login-clicked");
    expect(sent.map((m) => (m.type === "event" ? m.tag : m.data))).toEqual([
        "standard",
        "standard",
        "standard",
        "standard",
        "standard",
        "rapid",
        "rapid",
        "standard",
        "standard",
        { engaged: "yes", highIntent: "yes" },
    ]);
    expect(JSON.stringify(sent)).not.toContain("hidden");
});

test("An explorer can also be a member, with no identity, titles or search text", () => {
    const { sent, action, member } = journey();
    action("search-selected", { target: "track", source: "quick" });
    member();
    action("album-rated");
    expect(
        sent.filter((m) => m.type === "identify").map((m) => m.data),
    ).toEqual([{ engaged: "yes", explorer: "yes" }, { member: "yes" }]);
});

import { expect, test } from "bun:test";
import { authReturn } from "./return-path";

const id = "01111111-2222-4333-8444-555555555555";
function roundTrip(query: Record<string, string>) {
    const from = (url: string) =>
        authReturn(new URL(url, "https://example.org").searchParams);
    const start = authReturn(new URLSearchParams(query));
    const signup = from(start.signup);
    expect(signup.destination).toBe(start.destination);
    expect(from(signup.login)).toEqual(start);
    return signup.destination;
}
test("login, signup and email callback preserve only supported internal paths", () => {
    for (const type of ["release-groups", "albums", "artists", "tracks"]) {
        const next = "/" + type + "/" + id;
        expect(roundTrip({ next })).toBe(next);
    }
    for (const next of [
        "",
        "//bad.example",
        "https://bad.example",
        "/albums/" + id + "?next=1",
        "/tracks/../../",
        "/settings",
        "/artists/not-a-uuid",
    ])
        expect(roundTrip({ next })).toBe("/");
    expect(roundTrip({})).toBe("/");
    expect(roundTrip({ profile: ".." })).toBe("/");
    expect(roundTrip({ profile: "listener.1" })).toBe("/profile/listener.1");
    const connect =
        "client_id=abc&state=a%2Bb%3D&redirect_uri=https%3A%2F%2Fapp.example%2Fcb";
    expect(roundTrip({ connect })).toBe("/connect/mcp?" + connect);
});

test("only album pages can resume an album action after authentication", () => {
    for (const action of ["listen", "review", "rate"]) {
        expect(roundTrip({ next: "/albums/" + id, action })).toBe(
            "/albums/" + id + "?action=" + action,
        );
        expect(roundTrip({ next: "/tracks/" + id, action })).toBe(
            "/tracks/" + id,
        );
    }
    expect(roundTrip({ next: "/albums/" + id, action: "listen&other=x" })).toBe(
        "/albums/" + id,
    );
});

test("member ranking links preserve only a complete supported tab and kind", () => {
    const profile = "listener.1";
    for (const kind of ["albums", "tracks"])
        expect(roundTrip({ profile, tab: "rankings", kind })).toBe(
            "/profile/listener.1?tab=rankings&kind=" + kind,
        );
    for (const [tab, kind] of [
        ["rankings", "tracks&next=bad"],
        ["reviews", "tracks"],
        ["rankings", ""],
        ["", "albums"],
    ] as const)
        expect(roundTrip({ profile, tab, kind })).toBe("/profile/listener.1");
    expect(roundTrip({ profile: "..", tab: "rankings", kind: "albums" })).toBe(
        "/",
    );
});

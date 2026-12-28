import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { PreviewRow } from "@melolist/api/imports";
import type { ListenerState } from "../../app/(app)/albums/[mbid]/album-data";
import { checkPage } from "./accessibility";

const email = process.env.MELOLIST_UI_EMAIL;
const password = process.env.MELOLIST_UI_PASSWORD;
const album = process.env.MELOLIST_UI_ALBUM;
const profile = process.env.MELOLIST_UI_PROFILE;

test.skip(!email || !password, "Requires a local test account.");
let cookies: Awaited<ReturnType<BrowserContext["cookies"]>>;

test.beforeAll(async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL });
    try {
        await page.goto("/login");
        await page.getByLabel("Email or username").fill(email!);
        await page.getByLabel("Password", { exact: true }).fill(password!);
        await page
            .getByRole("button", { name: "Sign in", exact: true })
            .click();
        await page.getByRole("navigation", { name: "Main" }).waitFor();
        cookies = await page.context().cookies();
    } finally {
        await page.context().close();
    }
});

test.beforeEach(async ({ context }) => {
    await context.addCookies(cookies);
});

async function layout(page: Page, width: number) {
    await page.setViewportSize({ width, height: 844 });
    return page.evaluate(async () => {
        await document.fonts.ready;
        const nav = document.querySelector<HTMLElement>(
            'nav[aria-label="Main"]',
        )!;
        const { x, y } = document
            .querySelector("main h1")!
            .getBoundingClientRect();
        const links = Array.from(nav.querySelectorAll("a"), (link) => [
            link.offsetLeft,
            link.offsetTop,
        ]);
        return {
            links,
            x,
            y,
            height: nav.closest("header")!.offsetHeight,
            overflow: document.documentElement.scrollWidth - innerWidth,
        };
    });
}

test("all member sections keep navigation and titles in place", async ({
    page,
}) => {
    const widths = [
        320, 359, 360, 371, 372, 373, 375, 390, 767, 768, 900, 1440,
    ];
    const reference = new Map<number, Awaited<ReturnType<typeof layout>>>();
    for (const path of [
        "/",
        "/library",
        "/rankings",
        "/settings",
        "/reviews",
        "/discover",
        "/discover?q=Radiohead",
    ]) {
        await page.goto(path);
        const nav = page.getByRole("navigation", { name: "Main" });
        await expect(nav.getByRole("link")).toHaveText([
            "Home",
            "Discover",
            "Library",
            "Rankings",
        ]);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await checkPage(page);
        for (const width of widths) {
            const result = await layout(page, width);
            if (!reference.has(width)) reference.set(width, result);
            expect(result.overflow).toBeLessThanOrEqual(1);
            expect(new Set(result.links.map(([, top]) => top)).size).toBe(1);
            expect(result, path + " at " + width + "px").toEqual(
                reference.get(width),
            );
        }
    }
});

test("Undo retries a failed restore but never targets another album's save notice", async ({
    page,
}) => {
    let restores = 0;
    await page.route("**/users/me/discover/*", (route) => {
        const { action } = route.request().postDataJSON();
        return route.fulfill({
            status: action === "undo" && ++restores === 1 ? 503 : 200,
            json: {},
        });
    });
    await page.route("**/users/me/backlog/*", (route) =>
        route.fulfill({ json: { added: true } }),
    );
    await page.goto("/");
    const shelf = page.getByRole("region", { name: "Album recommendations" });
    const hide = shelf.getByRole("button", { name: /^Not interested in/ });
    test.skip((await hide.count()) < 2, "Requires two album recommendations.");
    const undo = shelf.getByRole("button", { name: "Undo" });
    const toast = shelf.getByRole("status");
    await hide.first().click();
    await expect(undo).toBeEnabled();
    await shelf.getByRole("button", { name: /^Want to listen/ }).first().click();
    await expect(toast).toContainText("saved to Want to listen");
    expect(await undo.count()).toBe(0);
    await toast.getByRole("button", { name: "Dismiss" }).click();
    await undo.click();
    await expect(toast).toContainText("Couldn’t restore");
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect(toast).toHaveCount(0);
    expect(restores).toBe(2);
});

test("review fields stay clear of the footer and Escape preserves the draft", async ({
    page,
}) => {
    test.skip(
        !album,
        "Set MELOLIST_UI_ALBUM to an album MBID in the test catalog.",
    );
    await page.goto("/albums/" + encodeURIComponent(album!));
    await page.getByRole("button", { name: /^(New review|Write a review)$/ }).click();
    const text = page.getByRole("textbox", { name: /Review \(required/ });
    const draft = "First line\nSecond line\nThird line\nFourth line\nLast line";
    await text.fill(draft);
    for (const width of [390, 1440]) {
        for (const height of [844, 540, 490, 350]) {
            await page.setViewportSize({ width, height });
            // Exercise the caret. On macOS, End scrolls the enclosing window.
            await text.press("x");
            await text.press("Backspace");
            for (const step of ["Tab", "Shift+Tab"]) {
                await expect
                    .poll(
                        () =>
                            page.evaluate(() => {
                                const el = document.activeElement!;
                                const { x, width, top, bottom } =
                                    el.getBoundingClientRect();
                                const hits = [top + 10, bottom - 10].map((y) =>
                                    document.elementFromPoint(x + width / 2, y),
                                );
                                if (
                                    el.matches("textarea,input") &&
                                    hits.every((hit) => hit === el)
                                )
                                    return "visible";
                                return {
                                    field: el.tagName,
                                    top,
                                    bottom,
                                    coveredBy: hits.map((hit) => hit?.tagName),
                                };
                            }),
                        { message: width + " × " + height + " before " + step },
                    )
                    .toBe("visible");
                await page.keyboard.press(step);
            }
            await expect(text).toBeFocused();
        }
    }
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Keep writing" }).click();
    await expect(text).toHaveValue(draft);
});

test("Log a listen resumes once and saves an optional zero in the same request", async ({ page }) => {
    test.skip(!album, "Requires a local test album.");
    const writes: unknown[] = [];
    await page.route("**/users/me/library/release-groups/*", (route) => {
        if (route.request().method() !== "PUT") return route.continue();
        writes.push(route.request().postDataJSON());
        return route.fulfill({ json: { listenInserted: true } });
    });
    const path = "/albums/" + encodeURIComponent(album!);
    await page.goto(path + "?action=listen");
    const dialog = page.getByRole("dialog", { name: "Log a listen" });
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(path);
    const date = dialog.getByLabel("Listened on");
    await date.fill("2125-01-02");
    await expect(date).toHaveAccessibleDescription("Choose today or an earlier date.");
    await expect(dialog.getByRole("button", { name: "Save listen" })).toBeDisabled();
    await date.fill("2025-01-02");
    await dialog.getByLabel("Add a rating").check();
    await dialog.getByLabel("Rating", { exact: true }).fill("0");
    await expect(dialog).toContainText("Only you can read your diary notes.");
    await dialog.getByRole("button", { name: "Save rating and listen" }).click();
    await expect(page.getByText(/Rated 0.0 · Listen logged for Jan 2, 2025/)).toBeVisible();
    expect(writes).toEqual([{ listenedAt: "2025-01-02", logId: expect.any(String), rating: 0 }]);
    await page.reload();
    await expect(page.getByRole("button", { name: "Log a listen" })).toBeEnabled();
    await expect(dialog).toBeHidden();
});

test("a track keeps the album edition and refreshes the site rating after an edit", async ({ page }) => {
    test.skip(!album, "Requires an album with multiple tracks.");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/albums/" + encodeURIComponent(album!));
    const tracks = page.locator('#tracklist a[href^="/tracks/"]');
    test.skip((await tracks.count()) < 2, "Requires two tracks on one edition.");
    let rated = false;
    await page.route(/\/users\/me\/track-ratings\/[a-f0-9-]+$/, (route) => {
        if (route.request().method() === "PUT") {
            expect(route.request().postDataJSON()).toEqual({ rating: 0 });
            rated = true;
            return route.fulfill({ json: {} });
        }
        return route.fulfill({
            json: {
                rating: rated ? 0 : null,
                scores: rated ? { count: 2, average: 4.8 } : { count: 1, average: 9.5 },
            },
        });
    });
    const target = await tracks.first().getAttribute("href");
    const edition = new URL(target!, page.url()).searchParams.get("edition");
    expect(edition).toBeTruthy();
    await tracks.first().press("Enter");
    await expect(page.getByText("One listener rated this 9.5")).toBeVisible();
    await checkPage(page);
    await page.getByRole("button", { name: "Rate track" }).click();
    await page.getByLabel("Rating", { exact: true }).fill("0");
    await page.getByRole("button", { name: "Save rating" }).click();
    await expect(page.getByText("4.8 from 2 ratings")).toBeVisible();
    const nearby = page.locator('section[aria-labelledby="sequence-heading"] a').first();
    await nearby.press("Enter");
    await expect(page).toHaveURL((url) =>
        url.searchParams.get("edition") === edition && url.pathname + url.search !== target,
    );
});

async function rateZeroAndClear(page: Page) {
    await page.getByRole("button", { name: "Rate album", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Your rating" });
    await editor.getByLabel("Rating", { exact: true }).fill("0");
    await editor.getByRole("button", { name: "Save rating" }).click();
    await page.getByRole("button", { name: "More album actions" }).click();
    const menu = page.getByRole("dialog", { name: "Manage album" });
    await expect(
        menu.getByRole("button", { name: "Listened", exact: true }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: /Edit album rating/ }).click();
    await page.getByRole("button", { name: "Clear rating" }).click();
    await page
        .getByRole("dialog", { name: "Clear rating?" })
        .getByRole("button", { name: "Clear rating" })
        .click();
    await expect(
        page.getByRole("button", { name: "Rate album", exact: true }),
    ).toBeEnabled();
}

test("clearing a rating allows removing Listened and keeps rating history", async ({
    page,
}) => {
    test.skip(!album, "Requires a local test album.");
    const at = "2025-01-02T12:00:00Z";
    const writes: unknown[] = [];
    let failOnce = true;
    let heard = false;
    let rating: number | null = null;
    const ratingChanges: ListenerState["ratingChanges"] = [];
    await page.route("**/users/me/library/release-groups/*", async (route) => {
        const request = route.request();
        if (request.method() === "PUT") {
            const fields = request.postDataJSON();
            writes.push(fields);
            if (fields.heard === false && failOnce) {
                failOnce = false;
                return route.fulfill({ status: 503, json: {} });
            }
            if ("rating" in fields) {
                ratingChanges.unshift({
                    at,
                    previous: rating,
                    rating: fields.rating,
                });
                rating = fields.rating;
                if (rating !== null) heard = true;
            }
            if ("heard" in fields) heard = fields.heard;
            return route.fulfill({ json: { listenInserted: false } });
        }
        return route.fulfill({
            json: {
                libraryItem: { heard, rating, listenedAt: null },
                ratingChanges,
                history: [],
                reviews: [],
                mainReview: null,
            },
        });
    });

    await page.goto("/albums/" + encodeURIComponent(album!));
    const more = page.getByRole("button", { name: "More album actions" });
    const menu = page.getByRole("dialog", { name: "Manage album" });
    const listened = menu.getByRole("button", {
        name: "Listened",
        exact: true,
    });
    await rateZeroAndClear(page);
    await more.click();
    await expect(listened).toBeEnabled();
    await listened.click();
    await expect(menu.getByRole("alert")).toContainText("Please try again");
    await expect(listened).toHaveAttribute("aria-pressed", "true");
    await expect(listened).toBeEnabled();
    await listened.click();
    await expect(page.getByText("Listening status removed")).toBeVisible();
    expect(writes).toEqual([
        { rating: 0, logId: expect.any(String) },
        { rating: null, logId: expect.any(String) },
        { heard: false },
        { heard: false },
    ]);

    await page.reload();
    await more.click();
    const mark = menu.getByRole("button", { name: "Mark as listened" });
    await expect(mark).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("Escape");
    await page.getByText("Rating history", { exact: true }).click();
    await expect(page.locator("#history li")).toHaveText([
        /0\.0.*Removed/,
        /0\.0/,
    ]);
    await more.click();
    await mark.click();
    await more.click();
    await expect(listened).toBeEnabled();
});

async function checkListenedRemoval(page: Page, via: "More" | "Manage") {
    test.skip(!album, "Requires an unlistened album in the local test catalog.");
    // Library is server-rendered. Use the local test API for both views.
    const ref = encodeURIComponent(album!);
    const endpoint = "/users/me/library/release-groups/" + ref;
    async function openAlbum() {
        const [response] = await Promise.all([
            page.waitForResponse(
                (r) =>
                    r.request().method() === "GET" && r.url().endsWith(endpoint),
            ),
            page.goto("/albums/" + ref),
        ]);
        expect(response.ok()).toBe(true);
        const api = new URL(response.url());
        expect(["localhost", "127.0.0.1", "[::1]"]).toContain(api.hostname);
        const state: ListenerState = await response.json();
        return { api, state };
    }
    const { api, state } = await openAlbum();
    const { libraryItem, ratingChanges } = state;
    test.skip(
        !!(libraryItem?.heard || libraryItem?.wanted || libraryItem?.archived),
        "Use an album without an existing listening status or queue entry.",
    );
    expect(libraryItem?.rating ?? null).toBeNull();
    expect(state.reviews).toHaveLength(0);
    expect(state.history).toHaveLength(0);
    // The catalog accepts an MBID, but library links use the local group ID.
    const catalog = await page.request.get(
        new URL("/catalog/release-groups/" + ref, api).href,
    );
    expect(catalog.ok()).toBe(true);
    const { releaseGroup } = await catalog.json();
    expect(releaseGroup.id).toBeTruthy();
    const history = page.locator("#history details li");
    await rateZeroAndClear(page);
    await expect(history).toHaveCount(ratingChanges.length + 2);
    await page.getByText("Rating history", { exact: true }).click();
    await expect(history.first()).toHaveText(/0\.0.*Removed/);
    await expect(history.nth(1)).toHaveText(/0\.0$/);
    const beforeRemoval = await history.allTextContents();

    // Keep the album open so More operates on the state from Clear rating.
    const library = via === "More" ? await page.context().newPage() : page;
    await library.goto("/library?view=albums");
    const card = library.getByRole("article").filter({
        has: library.locator(`a[href="/albums/${releaseGroup.id}"]`),
    });
    await expect(card).toBeVisible();
    const more = page.getByRole("button", { name: "More album actions" });
    if (via === "More") await more.click();
    else await card.getByRole("button", { name: /^Manage / }).click();
    const menu = page.getByRole("dialog", { name: "Manage album" });
    const listened = menu.getByRole("button", {
        name: "Listened",
        exact: true,
    });
    await expect(listened).toHaveAttribute("aria-pressed", "true");
    await expect(listened).toBeEnabled();
    await listened.click();
    await expect(page.getByText("Listening status removed")).toBeVisible();
    if (via === "Manage") await expect(card).toHaveCount(0);

    await library.reload();
    await expect(
        library.getByRole("button", { name: "Albums", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(card).toHaveCount(0);
    const { state: persisted } = await openAlbum();
    expect(persisted.libraryItem).toMatchObject({
        heard: false,
        archived: false,
        rating: null,
        listenedAt: null,
    });
    expect(persisted.ratingChanges).toEqual([
        { at: expect.any(String), previous: 0, rating: null },
        { at: expect.any(String), previous: null, rating: 0 },
        ...ratingChanges,
    ]);
    await more.click();
    await expect(
        menu.getByRole("button", { name: "Mark as listened" }),
    ).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("Escape");
    await page.getByText("Rating history", { exact: true }).click();
    await expect(history.first()).toBeVisible();
    await expect(history).toHaveText(beforeRemoval);
}

test("diary pagination appends one page and only reloads the full range after a date edit", async ({
    page,
}) => {
    const reads: [number, number][] = [];
    const rows = Array.from({ length: 121 }, (_, i) => ({
        id: "listen-" + i,
        title: "Record " + i,
        artist: "Example",
        mbid: null,
        artistMbid: null,
        cover: null,
        at: "2025-01-01T10:00:00Z",
        note: null,
    }));
    await page.route("**/users/me/collection/history?*", (route) => {
        const params = new URL(route.request().url()).searchParams;
        const offset = Number(params.get("offset"));
        const limit = Number(params.get("limit"));
        reads.push([offset, limit]);
        return route.fulfill({
            json: {
                items: rows.slice(offset, offset + limit),
                hasMore: offset + limit < rows.length,
            },
        });
    });
    await page.route("**/users/me/diary/listen-119", (route) => {
        const { date } = route.request().postDataJSON();
        const [edited] = rows.splice(119, 1);
        rows.unshift({ ...edited!, at: date + "T10:00:00Z" });
        return route.fulfill({ json: { ok: true } });
    });
    await page.goto("/library?view=diary");
    const entries = page
        .getByRole("region", { name: "Listening history" })
        .getByRole("article");
    await expect(entries).toHaveCount(30);
    reads.length = 0;
    const more = page.getByRole("button", { name: "Show earlier listens" });
    for (const count of [60, 90, 120]) {
        await more.click();
        await expect(entries).toHaveCount(count);
    }
    expect(reads).toEqual([[30, 30], [60, 30], [90, 30]]);
    reads.length = 0;
    await entries.last().getByRole("button", { name: /Edit listen/ }).click();
    await page.locator('input[name="listenedAt"]').fill("2025-01-02");
    await page.getByRole("button", { name: "Save date" }).click();
    await expect(entries.first()).toContainText("Record 119");
    await expect(entries).toHaveCount(120);
    expect(reads).toEqual([[0, 100], [100, 20]]);
    await more.click();
    await expect(entries).toHaveCount(121);
    expect(reads.at(-1)).toEqual([120, 30]);
});

test("album More removes Listened after clearing a rating and preserves history", async ({
    page,
}) => {
    await checkListenedRemoval(page, "More");
});

test("library Manage removes Listened after clearing a rating and preserves history", async ({
    page,
}) => {
    await checkListenedRemoval(page, "Manage");
});

for (const reason of ["review", "dated listen"]) {
    test(`a ${reason} keeps Listened locked without a current score`, async ({
        page,
    }) => {
        test.skip(!album, "Requires a local test album.");
        const at = "2025-01-02T12:00:00Z";
        const review = {
            id: "review",
            createdAt: at,
            body: "Worth a listen",
            tags: [],
            rating: 7,
        };
        const dated = reason === "dated listen";
        await page.route("**/users/me/library/release-groups/*", (route) =>
            route.fulfill({
                json: {
                    libraryItem: {
                        heard: true,
                        rating: null,
                        listenedAt: dated ? at : null,
                    },
                    ratingChanges: [],
                    history: dated ? [{ id: "listen", at, note: null }] : [],
                    reviews: dated ? [] : [review],
                    mainReview: dated ? null : review,
                },
            }),
        );
        await page.goto("/albums/" + encodeURIComponent(album!));
        await page.getByRole("button", { name: "More album actions" }).click();
        await expect(
            page.getByRole("button", { name: "Listened", exact: true }),
        ).toBeDisabled();
    });
}

for (const [view, kind] of [
    ["Your reviews", "main"],
    ["Profile", "main"],
    ["Your reviews", "secondary"],
] as const) {
    test(`${view} explains the rating after deleting the ${kind} review`, async ({
        page,
    }) => {
        const group = process.env.MELOLIST_UI_REVIEW_ALBUM;
        test.skip(
            !group,
            "Use a test album with an earlier 7/10 review and a main 9/10 review.",
        );
        // Keep the fixture intact. Fail the first confirmation, then succeed.
        let attempts = 0;
        await page.route("**/users/me/reviews/**", async (route) => {
            if (route.request().method() === "GET")
                return route.fulfill({
                    json: {
                        likes: 0,
                        comments: 0,
                        version: "fixture",
                        listen: false,
                    },
                });
            if (route.request().method() === "DELETE")
                return route.fulfill({
                    status: ++attempts === 1 ? 500 : 200,
                    json: {},
                });
            return route.abort();
        });
        await page.goto("/reviews");
        if (view === "Profile") {
            await page
                .getByRole("button", { name: "Open profile menu" })
                .click();
            const href = await page
                .getByRole("link", { name: "Profile", exact: true })
                .getAttribute("href");
            await page.goto(href + "?tab=reviews");
        }
        const highest = page.getByRole("button", { name: "Highest rated" });
        await highest.click();
        const reviews = page.getByRole("article").filter({
            has: page.locator(`a[href="/albums/${group}"]`),
        });
        await expect(reviews).toHaveCount(2);
        const main = reviews.filter({ hasText: "9.0/10" });
        const earlier = reviews.filter({ hasText: "7.0/10" });
        const target = kind === "main" ? main : earlier;
        const dialog = page.getByRole("dialog");
        const open = target.getByRole("button", { name: /^Delete review of/ });
        async function remove() {
            await open.click();
            await dialog.getByRole("button", { name: "Delete review" }).click();
        }
        async function checkNotice(row: typeof main, message: string) {
            await row.getByRole("button", { name: /^Edit review of/ }).click();
            await expect(dialog).toContainText(message);
            await dialog.getByRole("button", { name: "Cancel" }).click();
        }
        const updates = "Saving it also updates your album rating.";
        const keeps = "Saving it keeps your current album rating.";
        await open.click();
        await dialog.getByRole("button", { name: "Cancel" }).click();
        await expect(reviews).toHaveCount(2);
        expect(attempts).toBe(0);

        await remove();
        await expect(dialog.getByRole("alert")).toBeVisible();
        await dialog.getByRole("button", { name: "Cancel" }).click();
        await expect(reviews).toHaveCount(2);
        await checkNotice(main, updates);
        await checkNotice(earlier, keeps);

        await remove();
        await expect(target).toHaveCount(0);
        await expect(highest).toHaveAttribute("aria-pressed", "true");
        await checkNotice(kind === "main" ? earlier : main, updates);
    });
}

test("Back reopens the Top 500 at the selected track", async ({ page }) => {
    test.skip(
        !profile,
        "Set MELOLIST_UI_PROFILE to a handle with at least 105 visible tracks.",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/profile/" + encodeURIComponent(profile!) + "?tab=tracks");
    await page.getByRole("button", { name: "Top 500" }).click();
    const track = page.locator('main a[href^="/tracks/"]').nth(104);
    await track.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const href = await track.getAttribute("href");
    const top = await track.evaluate((el) => el.getBoundingClientRect().top);
    await track.click();
    await page.waitForURL("**/tracks/**");
    await page.goBack();
    await expect(track).toBeFocused();
    await expect(track).toHaveAttribute("href", href!);
    await expect
        .poll(() =>
            track
                .evaluate((el) => el.getBoundingClientRect().top)
                .then((y) => Math.abs(y - top)),
        )
        .toBeLessThanOrEqual(4);
});

test("an unsaved profile stays protected from another Settings tab", async ({
    page,
}) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings");
    const bio = page.getByRole("textbox", { name: "Bio", exact: true });
    const settings = page.getByRole("navigation", { name: "Settings" });
    const library = page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Library" });
    const confirm = page.getByRole("dialog", {
        name: "Discard profile changes?",
    });
    const draft = (await bio.inputValue()) === "Draft" ? "Draft 2" : "Draft";
    await bio.fill(draft);
    await settings.getByRole("link", { name: "Privacy" }).click();
    await expect(bio).toBeHidden();
    await library.click();
    await expect(
        confirm.getByRole("button", { name: "Keep editing" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(library).toBeFocused();
    await settings.getByRole("link", { name: "Profile", exact: true }).click();
    await expect(bio).toHaveValue(draft);
    await library.click();
    await confirm.getByRole("button", { name: "Discard changes" }).click();
    await expect(page).toHaveURL(/\/library$/);
});

test("a delayed session keeps Discover aligned without a guest prompt", async ({
    page,
}) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
        release = resolve;
    });
    const pattern = "**/auth/get-session**";
    await page.route(pattern, async (route) => {
        await ready;
        await route.continue();
    });
    const title = page.getByRole("heading", { level: 1, name: "Discover" });
    const request = page.waitForRequest(pattern);
    await page.goto("/discover", { waitUntil: "domcontentloaded" });
    await request;
    const position = async () =>
        title.evaluate(async (e) => {
            await document.fonts.ready;
            const { x, y } = e.getBoundingClientRect();
            return { x, y };
        });
    const initial = await position();
    try {
        await expect(
            page.getByRole("link", { name: /^Sign in$|^Join free$/ }),
        ).toHaveCount(0);
    } finally {
        release();
    }
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    expect(await position()).toEqual(initial);
});

async function openImportDraft(page: Page) {
    const draft = {
        id: "sample-draft",
        source: "Sample ratings",
        expiresAt: "2030-01-01T00:00:00Z",
        count: 3,
        imported: null,
        hasBatch: false,
    };
    const rows: PreviewRow[] = ["Alpha", "Bravo", "Charlie"].map((title) => ({
        album: { title, artist: "Example", rating: 80, heard: true },
        match: {
            id: title.toLowerCase(),
            title,
            artist: "Example",
            year: null,
            rating: null,
            heard: false,
            wanted: false,
            archived: false,
        },
        ambiguous: false,
        revision: 1,
    }));
    const refreshed = structuredClone(rows);
    for (const row of refreshed) row.revision = 2;
    const submissions: unknown[] = [];
    const path = "**/users/me/imports";
    const preview = path + "/" + draft.id;
    await page.route(path, (route) =>
        route.fulfill({
            json: { drafts: submissions.length < 2 ? [draft] : [] },
        }),
    );
    await page.route(preview, (route) =>
        route.fulfill({ json: submissions.length ? refreshed : rows }),
    );
    await page.route(preview + "/apply", (route) => {
        const request = route.request();
        expect(request.method()).toBe("POST");
        const body = request.postDataJSON();
        submissions.push(body);
        return submissions.length === 1
            ? route.fulfill({ status: 409, json: { error: "Draft changed" } })
            : route.fulfill({ json: { imported: body.picks.length } });
    });
    await page.route(preview + "/batch", (route) =>
        route.fulfill({ json: { albums: [], eligible: false } }),
    );
    await page.goto("/settings?tab=imports");
    await page.getByRole("button", { name: "Review", exact: true }).click();
    await expect(page.getByText("3 of 3 selected")).toBeVisible();
    return { submissions, refreshed, preview };
}

test("Reload matches keeps an excluded album out of both import requests", async ({
    page,
}) => {
    const { submissions } = await openImportDraft(page);
    const bravo = page.getByRole("checkbox", { name: /Bravo/ });
    await bravo.uncheck();
    const submit = page.getByRole("button", { name: "Import 2 albums" });
    await submit.click();
    const reload = page.getByRole("button", { name: "Reload matches" });
    await expect(reload).toBeVisible();
    const picks = [
        { index: 0, id: "alpha", previous: null, replace: false },
        { index: 2, id: "charlie", previous: null, replace: false },
    ];
    const first = { picks, revision: 1, skipped: ["excluded"] };
    expect(submissions).toEqual([first]);
    await reload.click();
    await expect(page.getByText("2 of 3 selected")).toBeVisible();
    await expect(bravo).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Alpha/ })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Charlie/ })).toBeChecked();
    await submit.click();
    await expect(page.getByText(/2 albums imported/)).toBeVisible();
    expect(submissions).toEqual([first, { ...first, revision: 2 }]);
});

test("a failed reload preserves exclusions while a changed match awaits approval", async ({
    page,
}) => {
    const { submissions, refreshed, preview } = await openImportDraft(page);
    const charlie = refreshed[2]!.match!;
    charlie.id = "delta";
    charlie.title = "Delta";
    const bravo = page.getByRole("checkbox", { name: /Bravo/ });
    await bravo.uncheck();
    const submit = page.getByRole("button", { name: "Import 2 albums" });
    await submit.click();
    const reload = page.getByRole("button", { name: "Reload matches" });
    await expect(reload).toBeVisible();
    await page.route(
        preview,
        (route) => route.fulfill({ status: 503, json: {} }),
        { times: 1 },
    );
    await reload.click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
        "Couldn’t load this draft.",
    );
    await reload.click();
    await expect(page.getByText("1 of 3 selected")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /Alpha/ })).toBeChecked();
    await expect(bravo).not.toBeChecked();
    const rematched = page.getByRole("checkbox", { name: /Charlie.*Delta/ });
    await expect(rematched).not.toBeChecked();
    await rematched.check();
    await submit.click();
    await expect(page.getByText(/2 albums imported/)).toBeVisible();
    expect(submissions[1]).toEqual({
        picks: [
            { index: 0, id: "alpha", previous: null, replace: false },
            { index: 2, id: "delta", previous: null, replace: false },
        ],
        revision: 2,
        skipped: ["excluded"],
    });
});

test("a new match and a newly stored zero require a fresh selection", async ({
    page,
}) => {
    const { refreshed, submissions } = await openImportDraft(page);
    const alpha = refreshed[0]!.match!;
    alpha.rating = 0;
    alpha.heard = true;
    const charlie = refreshed[2]!.match!;
    charlie.id = "delta";
    charlie.title = "Delta";
    await page.getByRole("button", { name: "Import 3 albums" }).click();
    await page.getByRole("button", { name: "Reload matches" }).click();
    await expect(page.getByText("1 of 3 selected")).toBeVisible();
    const replace = page.getByRole("checkbox", {
        name: /Alpha.*Replace 0\/10/,
    });
    const rematched = page.getByRole("checkbox", { name: /Charlie.*Delta/ });
    await expect(replace).not.toBeChecked();
    await expect(rematched).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Bravo/ })).toBeChecked();
    await rematched.check();
    await expect(page.getByText("2 of 3 selected")).toBeVisible();
    await rematched.uncheck();
    await replace.check();
    const submit = page.getByRole("button", { name: "Import 2 albums" });
    await submit.click();
    await page.getByRole("button", { name: "Keep reviewing" }).click();
    await expect(replace).toBeChecked();
    expect(submissions).toHaveLength(1);
    await submit.click();
    await page.getByRole("button", { name: "Import and replace" }).click();
    await expect(page.getByText(/2 albums imported/)).toBeVisible();
    expect(submissions[1]).toEqual({
        picks: [
            { index: 1, id: "bravo", previous: null, replace: false },
            { index: 0, id: "alpha", previous: 0, replace: true },
        ],
        revision: 2,
        skipped: ["excluded"],
    });
});

test("a new duplicate on reload requires choosing which source row to import", async ({
    page,
}) => {
    const { refreshed } = await openImportDraft(page);
    refreshed[1]!.match = refreshed[0]!.match;
    await page.getByRole("button", { name: "Import 3 albums" }).click();
    await page.getByRole("button", { name: "Reload matches" }).click();
    await expect(page.getByText("1 of 3 selected")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /^Alpha/ })).not.toBeChecked();
    const bravo = page.getByRole("checkbox", { name: /^Bravo/ });
    await expect(bravo).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: /^Charlie/ })).toBeChecked();
    await bravo.check();
    await expect(page.getByText("2 of 3 selected")).toBeVisible();
});

test("preview shortcuts never vote or undo a duel", async ({ page }) => {
    const writes: string[] = [];
    await page.route("**/users/me/rankings/albums", (route) => {
        if (route.request().method() !== "POST") return route.continue();
        writes.push(route.request().postDataJSON().command.action);
        return route.fulfill({ json: { revision: 1 } });
    });
    await page.route("**/catalog/public/listen/album/*", (route) =>
        route.fulfill({ json: { apple: "123" } }),
    );
    await page.goto("/rankings");
    const duel = page.getByRole("article", { name: "Duel controls" });
    const covers = duel.getByRole("button", { name: /^Choose / });
    test.skip((await covers.count()) < 2, "Requires two eligible albums.");
    const pair = await covers.allTextContents();
    const trigger = duel.getByRole("button", { name: /^Preview / }).first();
    await trigger.press("ArrowRight");
    await trigger.press("Enter");
    const panel = duel.getByRole("region", { name: "Apple Music preview" });
    const block = panel.getByRole("button", { name: "Block" });
    await expect(panel).toBeVisible();
    await expect(
        panel.getByRole("button", { name: "Close preview" }),
    ).toBeFocused();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await block.press("ArrowLeft");
    await block.press("z");
    await block.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(panel).toHaveCount(0);
    await trigger.click();
    const right = duel.getByRole("button", { name: /^Preview / }).last();
    const swap = panel.getByRole("button", { name: "Switch preview" });
    await swap.press("Enter");
    await expect(swap).toBeFocused();
    await expect(right).toHaveAttribute("aria-expanded", "true");
    await swap.press("Enter");
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await right.click();
    await expect(panel).toHaveCount(1);
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(right).toHaveAttribute("aria-expanded", "true");
    await expect(panel.locator("strong")).toHaveText(
        await covers.last().locator("strong").innerText(),
    );
    await expect(covers).toHaveText(pair);
    expect(writes).toEqual([]);
    await duel.getByRole("button", { name: "Skip" }).click();
    await expect(panel).toHaveCount(0);
    await expect.poll(() => writes).toEqual(["skip"]);
});

test("Apple Music previews respect the browser privacy setting across tabs", async ({
    page,
}) => {
    await page.goto("/rankings");
    const preview = page
        .getByRole("button", { name: /^Preview .* on Apple Music$/ })
        .first();
    test.skip(!(await preview.count()), "Requires two eligible albums.");
    await page.route("**/catalog/public/listen/album/*", (route) =>
        route.fulfill({ json: { apple: "123" } }),
    );
    await page.route("https://embed.music.apple.com/**", (route) =>
        route.fulfill({ contentType: "text/html", body: "<p>Test player</p>" }),
    );
    const settings = await page.context().newPage();
    await settings.goto("/settings?tab=privacy");
    const group = settings.getByRole("group", { name: "Apple Music previews" });
    await group.getByRole("radio", { name: "Allow" }).check();
    await settings.reload();
    await expect(group.getByRole("radio", { name: "Allow" })).toBeChecked();
    await preview.click();
    const frame = page.locator('iframe[title^="Apple Music preview"]');
    await expect(frame).toHaveCount(1);
    await group.getByRole("radio", { name: "Block" }).check();
    await expect(frame).toHaveCount(0);
    await expect(
        page.getByRole("button", { name: "Change choice" }),
    ).toBeVisible();
    await group.getByRole("radio", { name: "Ask next time" }).check();
    await expect(
        page.getByRole("button", { name: "Allow and load" }),
    ).toBeVisible();
    await settings.close();
});

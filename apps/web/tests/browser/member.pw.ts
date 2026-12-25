import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { PreviewRow } from "@melolist/api/imports";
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

test("review fields stay clear of the footer and Escape preserves the draft", async ({
    page,
}) => {
    test.skip(
        !album,
        "Set MELOLIST_UI_ALBUM to an album MBID in the test catalog.",
    );
    await page.goto("/albums/" + encodeURIComponent(album!));
    await page.getByRole("button", { name: /^(New|Write) review$/ }).click();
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

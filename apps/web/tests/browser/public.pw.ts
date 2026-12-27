import { expect, test } from "@playwright/test";
import { checkPage } from "./accessibility";

for (const width of [390, 1440]) {
    test.describe("Visitor at " + width + "px", () => {
        test.use({
            viewport: { width, height: 844 },
            colorScheme: width === 390 ? "light" : "dark",
        });
        test("the shelf remembers the chosen album and the diary example can collapse", async ({
            page,
        }) => {
            await page.goto("/");
            const choice = page.getByRole("button", {
                name: "Blonde by Frank Ocean",
            });
            await choice.click();
            const start = page
                .getByRole("link", { name: "Start with Blonde" })
                .first();
            await start.press("Enter");
            await expect(page).not.toHaveURL((url) => url.pathname === "/");
            await page.goBack();
            await expect(choice).toHaveAttribute("aria-pressed", "true");
            await expect(start).toBeFocused();
            const diary = page.getByRole("button", {
                name: /Keep a listening diary/,
            });
            await expect(page.getByText(/Private note/)).toHaveCount(2);
            await diary.press("Enter");
            await expect(diary).toHaveAttribute("aria-expanded", "false");
        });
        test("sign-in explains errors and focuses the first invalid field", async ({
            page,
        }) => {
            await page.goto("/login");
            await checkPage(page);
            const submit = page.getByRole("button", {
                name: "Sign in",
                exact: true,
            });
            const email = page.getByLabel("Email or username");
            await submit.click();
            await expect(email).toBeFocused();
            await expect(email).toHaveAccessibleDescription(
                "Enter your email or username.",
            );
            await email.fill("listener@example.invalid");
            await submit.click();
            const password = page.getByLabel("Password", { exact: true });
            await expect(password).toBeFocused();
            await expect(password).toHaveAccessibleDescription(
                "Enter your password.",
            );
        });
        test("Discover keeps the search box and selected category across submissions", async ({
            page,
        }) => {
            await page.goto("/discover");
            const field = page.getByRole("searchbox");
            await checkPage(page);
            const box = await field.boundingBox();
            await field.fill("Radiohead");
            await field.press("Enter");
            const tabs = page.getByRole("navigation", {
                name: "Filter results",
            });
            const albums = tabs.getByRole("link", { name: "Albums" });
            await expect(albums).toBeVisible();
            await field.fill("Blonde");
            await albums.click();
            await expect(field).toHaveValue("Blonde");
            await expect(page).toHaveURL(
                (url) =>
                    url.searchParams.get("q") === "Blonde" &&
                    url.searchParams.get("type") === "albums",
            );
            await expect(albums).toHaveAttribute("aria-current", "page");
            await field.fill("Dummy");
            await field.press("Enter");
            await expect(page).toHaveURL(
                (url) =>
                    url.searchParams.get("type") === "albums" &&
                    url.searchParams.get("q") === "Dummy",
            );
            await expect(albums).toHaveAttribute("aria-current", "page");
            await expect(field).toHaveValue("Dummy");
            await checkPage(page);
            expect(await field.boundingBox()).toEqual(box);
        });
    });
}

test("Tracks opens the track directory and a recording with its album context", async ({
    page,
}) => {
    test.skip(
        !process.env.MELOLIST_UI_ALBUM,
        "Requires a local catalog with recordings.",
    );
    await page.setViewportSize({ width: 320, height: 780 });
    await page.goto("/tracks");
    await expect(page).toHaveURL("/discover/tracks");
    await expect(page.getByRole("searchbox")).toHaveAccessibleName(
        "Search tracks",
    );
    await checkPage(page);
    const row = page.locator('main a[href^="/track/"]').first();
    const title = await row.locator("strong").innerText();
    await row.press("Enter");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.getByRole("link", { name: /^On .+ →$/ })).toBeVisible();
    await checkPage(page);
});

test("typing during a search preserves the next query for filters", async ({
    page,
}) => {
    await page.goto("/discover");
    const field = page.getByRole("searchbox");
    await field.fill("Radiohead");
    await field.press("Enter");
    await field.fill("Blonde");
    const tabs = page.getByRole("navigation", { name: "Filter results" });
    await tabs.getByRole("link", { name: "Albums" }).click();
    await expect(page).toHaveURL(/q=Blonde&type=albums/);
    await expect(field).toHaveValue("Blonde");
    await page.goBack();
    await expect(field).toHaveValue("Radiohead");
});

test.describe("Account forms without JavaScript", () => {
    test.use({ javaScriptEnabled: false });
    test("credentials cannot be submitted before the form is ready", async ({
        page,
    }) => {
        for (const path of ["/login", "/signup", "/forgot-password"]) {
            await page.goto(path);
            const form = page.locator("main form");
            await expect(form.locator("button[type=submit]")).toBeDisabled();
            await expect(form.locator("input").first()).toBeDisabled();
            await expect(form).toHaveAttribute("method", "post");
            await expect(page.getByText(/enable JavaScript/i)).toBeVisible();
        }
    });
});

test("public navigation keeps two rows when text grows", async ({ page }) => {
    await page.goto("/charts");
    const header = page.getByRole("banner");
    const nav = header.getByRole("navigation", { name: "Explore" });
    await expect(nav.getByText("New releases")).toBeVisible();
    for (const [width, size] of [
        [320, 20],
        [390, 24],
    ] as const) {
        await page.setViewportSize({ width, height: 710 });
        await page.evaluate((size) => {
            document.documentElement.style.fontSize = size + "px";
        }, size);
        await page.evaluate(() => document.fonts.ready);
        expect(
            await header.evaluate((el) => el.getBoundingClientRect().height),
        ).toBeLessThanOrEqual(110);
        expect(
            await nav.evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBe(0);
    }
    const menu = nav.locator("summary");
    await menu.press("Enter");
    await expect(
        nav.getByRole("link", { name: "Latest reviews" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
});

test("missing guides keep a meaningful title and return path", async ({
    page,
}) => {
    const response = await page.goto("/guides/unknown-demo");
    expect(response?.status()).toBe(404);
    await expect(page).toHaveTitle("Page unavailable · MeloList");
    const main = page.getByRole("main");
    await expect(
        main.getByRole("link", { name: "Listening guides" }),
    ).toHaveAttribute("href", "/guides");
    await expect(
        main.getByRole("link", { name: "Discover music" }),
    ).toHaveAttribute("href", "/discover");
    await checkPage(page);
});

test("visitors can read the legal pages from the home footer without signing in", async ({
    page,
}) => {
    await page.goto("/");
    const footer = page.getByRole("contentinfo");
    for (const [name, path] of [
        ["Legal Notice", "/legal"],
        ["Privacy Policy", "/privacy"],
        ["Terms of Use", "/terms"],
    ] as const) {
        const link = footer.getByRole("link", { name });
        await expect(link).toHaveAttribute("href", path);
        await link.press("Enter");
        await expect(page).toHaveURL(path);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
        await expect(
            page
                .getByRole("main")
                .getByRole("link", {
                    name: "contact@melolist.com",
                })
                .first(),
        ).toHaveAttribute(
            "href",
            "mailto:contact@melolist.com?subject=%5BMeloList%5D%20",
        );
        await checkPage(page);
    }
});

test("sign-up keeps entered details while reading the terms and privacy policy", async ({
    page,
}) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/signup");
    const form = page.locator("main form");
    const username = form.getByLabel("Username");
    await expect(
        form.getByRole("button", { name: "Create account" }),
    ).toHaveAccessibleDescription(
        /Your profile is public by default.*agree to our Terms of Use.*acknowledge our Privacy Policy/,
    );
    await username.fill("newlistener");
    await form.getByLabel("Password", { exact: true }).focus();
    for (const name of ["Terms of Use", "Privacy Policy"]) {
        await page.keyboard.press("Tab");
        const link = form.getByRole("link", { name });
        await expect(link).toBeFocused();
        const opened = page.waitForEvent("popup");
        await link.press("Enter");
        const policy = await opened;
        await expect(policy.getByRole("heading", { level: 1 })).toHaveText(
            name,
        );
        await checkPage(policy);
        await policy.close();
    }
    await page.keyboard.press("Tab");
    await expect(
        form.getByRole("button", { name: "Create account" }),
    ).toBeFocused();
    await expect(username).toHaveValue("newlistener");
    await checkPage(page);
});

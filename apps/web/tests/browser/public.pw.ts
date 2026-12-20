import { expect, test } from "@playwright/test";
import { checkPage } from "./accessibility";

for (const width of [390, 1440]) {
    test.describe("Visitor at " + width + "px", () => {
        test.use({
            viewport: { width, height: 844 },
            colorScheme: width === 390 ? "light" : "dark",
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
            await albums.click();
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

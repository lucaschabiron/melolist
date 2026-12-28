import { test, expect } from "@playwright/test";

test("album and track previews load only on consent and fall back to search", async ({
    page,
}) => {
    const album = process.env.MELOLIST_UI_ALBUM;
    test.skip(!album, "Requires a local album with recordings.");
    await page.setViewportSize({ width: 320, height: 780 });
    const lookups: string[] = [];
    const frames: string[] = [];
    await page.route("**/catalog/public/listen/**", (route) => {
        lookups.push(new URL(route.request().url()).pathname);
        return route.fulfill({
            json: { apple: lookups.length === 2 ? "bad/id" : "123" },
        });
    });
    await page.route("https://embed.music.apple.com/**", (route) => {
        frames.push(route.request().url());
        return route.fulfill({
            contentType: "text/html",
            body: "<p>Test player</p>",
        });
    });

    await page.goto("/album/" + encodeURIComponent(album!));
    const previews = page.getByRole("button", {
        name: /^Preview .* on Apple Music$/,
    });
    const dialog = page.getByRole("dialog", { name: "Apple Music preview" });
    const allow = dialog.getByRole("button", { name: "Allow once and load" });
    await expect(previews.nth(1)).toBeVisible();
    const layout = await page.evaluate(() => {
        const numbers = document.querySelectorAll(
            "main a[href^='/track/'] > small:first-child",
        );
        return {
            overflow: document.documentElement.scrollWidth - innerWidth,
            tracks: numbers.length,
            wrapped: Array.from(numbers).filter(
                (el) =>
                    el.getBoundingClientRect().height >
                    Math.ceil(parseFloat(getComputedStyle(el).lineHeight)),
            ).length,
        };
    });
    expect(layout.tracks).toBeGreaterThan(0);
    expect(layout.overflow).toBe(0);
    expect(layout.wrapped).toBe(0);
    expect(lookups).toEqual([]);
    await previews.first().press("Enter");
    await expect(allow).toBeVisible();
    expect(lookups[0]).toContain("/listen/album/");
    expect(frames).toEqual([]);
    await allow.click();
    await expect
        .poll(() => frames)
        .toEqual(["https://embed.music.apple.com/fr/album/123"]);
    await dialog.getByRole("button", { name: "Close" }).press("Escape");
    await expect(previews.first()).toBeFocused();
    await expect(
        page.locator('iframe[title^="Apple Music preview"]'),
    ).toHaveCount(0);

    await previews.nth(1).click();
    await expect(
        dialog.getByRole("link", { name: "Search on Apple Music" }),
    ).toBeVisible();
    expect(lookups[1]).toContain("/listen/track/");
    await expect(allow).toHaveCount(0);
    await dialog.getByRole("button", { name: "Try again" }).click();
    await expect(allow).toBeVisible();
    expect(frames).toHaveLength(1);
    await allow.click();
    await expect
        .poll(() => frames.at(-1))
        .toBe("https://embed.music.apple.com/fr/song/123");
});

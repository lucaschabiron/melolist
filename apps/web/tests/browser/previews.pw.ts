import { test, expect } from "@playwright/test";

test("album and track previews load only on consent and fall back to search", async ({
    page,
}) => {
    const album = process.env.MELOLIST_UI_ALBUM;
    test.skip(!album, "Requires a local album with recordings.");
    await page.setViewportSize({ width: 320, height: 780 });
    const lookups: URL[] = [];
    const frames: string[] = [];
    await page.route("**/catalog/public/listen/**", (route) => {
        lookups.push(new URL(route.request().url()));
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
    const dock = page.getByRole("region", { name: "Apple Music preview" });
    const allow = dock.getByRole("button", { name: "Allow and load" });
    await expect(previews.nth(1)).toBeVisible();
    const layout = await page.evaluate(() => {
        const numbers = document.querySelectorAll("main [data-track-number]");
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
    await expect(dock).toHaveCSS("position", "fixed");
    await expect(previews.first()).toHaveAttribute("aria-expanded", "true");
    await expect(
        dock.getByRole("button", { name: "Close preview" }),
    ).toBeFocused();
    expect(lookups[0]!.pathname).toContain("/listen/album/");
    expect(lookups[0]!.search).toBe("");
    expect(frames).toEqual([]);
    await allow.click();
    await expect
        .poll(() => frames)
        .toEqual(["https://embed.music.apple.com/fr/album/123"]);
    const albumFrame = dock.locator("iframe");
    const mounted = await albumFrame.elementHandle();
    await dock.getByRole("button", { name: "Minimize preview" }).press("Enter");
    await expect(albumFrame).toBeHidden();
    await expect(dock).toHaveAttribute("data-folded", "true");
    expect(
        await dock.evaluate((node) => node.getBoundingClientRect().height),
    ).toBeLessThan(88);
    await dock.getByRole("button", { name: "Expand preview" }).press("Enter");
    await expect(albumFrame).toBeVisible();
    expect(await mounted.evaluate((node) => node.isConnected)).toBe(true);
    expect(frames).toHaveLength(1);
    await dock.getByRole("button", { name: "Close preview" }).press("Escape");
    await expect(previews.first()).toBeFocused();
    await expect(dock).toHaveCount(0);
    await expect(previews.first()).toHaveAttribute("aria-expanded", "false");
    expect(
        await page.evaluate(
            () => getComputedStyle(document.body).paddingBottom,
        ),
    ).toBe("0px");
    await expect(
        page.locator('iframe[title^="Apple Music preview"]'),
    ).toHaveCount(0);

    await previews.nth(1).click();
    await expect(
        dock.getByRole("link", { name: "Search on Apple Music" }),
    ).toBeVisible();
    expect(lookups[1]!.pathname).toContain("/listen/track/");
    const firstTrack = await page
        .locator("main a[href^='/track/']")
        .first()
        .getAttribute("href");
    const trackId = new URL(firstTrack!, page.url()).searchParams.get("track");
    expect(trackId).toBeTruthy();
    expect(lookups[1]!.searchParams.get("trackId")).toBe(trackId);
    await expect(allow).toHaveCount(0);
    await dock.getByRole("button", { name: "Try again" }).click();
    await expect(allow).toHaveCount(0);
    await expect
        .poll(() => frames.at(-1))
        .toBe("https://embed.music.apple.com/fr/song/123");
    expect(lookups[2]!.href).toBe(lookups[1]!.href);
    if ((await previews.count()) > 2) {
        const previous = dock.getByRole("button", { name: "Previous track" });
        await expect(previous).toBeDisabled();
        await dock.getByRole("button", { name: "Next track" }).press("Enter");
        await expect(previews.nth(2)).toHaveAttribute("aria-expanded", "true");
        await previous.press("Enter");
        await expect(previews.nth(1)).toHaveAttribute("aria-expanded", "true");
        await expect(dock.locator("iframe")).toHaveCount(1);
    }

    await previews.first().click();
    await expect(dock).toHaveCount(1);
    await expect(dock.locator("iframe")).toHaveAttribute(
        "src",
        /\/album\/123$/,
    );
    await expect(previews.nth(1)).toHaveAttribute("aria-expanded", "false");
    await previews.last().press("Enter");
    await expect(dock.locator("iframe")).toHaveAttribute("src", /\/song\/123$/);
    await expect(page.locator("iframe")).toHaveCount(1);
    for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 780 });
        const trackLink = page.locator("main a[href^='/track/']").last();
        const available = await trackLink.evaluate((link) => {
            const row = link.parentElement!;
            return link.clientWidth / row.clientWidth;
        });
        expect(available).toBeGreaterThan(0.7);
        await expect
            .poll(() =>
                dock.evaluate((el) => {
                    window.scrollTo(0, document.documentElement.scrollHeight);
                    const rect = el.getBoundingClientRect();
                    const bottom = document
                        .querySelector("footer")!
                        .getBoundingClientRect().bottom;
                    return (
                        Math.abs(rect.bottom - innerHeight) <= 1 &&
                        bottom <= rect.top + 1 &&
                        el.scrollWidth <= el.clientWidth &&
                        document.documentElement.scrollWidth <= innerWidth
                    );
                }),
            )
            .toBe(true);
    }
    await page.reload();
    await previews.first().click();
    const frame = dock.locator("iframe");
    await expect(frame).toHaveCount(1);
    await expect(allow).toHaveCount(0);
    await dock.getByRole("button", { name: "Preview settings" }).click();
    await dock.getByRole("button", { name: "Turn off previews" }).click();
    await expect(frame).toHaveCount(0);
    await page.reload();
    await previews.nth(1).click();
    const change = dock.getByRole("button", { name: "Change choice" });
    await expect(change).toBeVisible();
    await expect(frame).toHaveCount(0);
    await expect(allow).toHaveCount(0);
    await change.click();
    await expect(allow).toBeVisible();
    await dock.getByRole("button", { name: "Block", exact: true }).click();
    await expect(change).toBeVisible();
    await expect(
        dock.getByRole("button", { name: "Close preview" }),
    ).toBeFocused();
    await expect(frame).toHaveCount(0);
    const privacy = await page.context().newPage();
    await privacy.goto("/privacy");
    const options = privacy.getByRole("group", {
        name: "Apple Music previews",
    });
    await expect(options.getByRole("radio", { name: "Block" })).toBeChecked();
    await options.getByRole("radio", { name: "Ask next time" }).check();
    await expect(allow).toBeVisible();
    await allow.click();
    await expect(frame).toHaveCount(1);
    await options.getByRole("radio", { name: "Block" }).check();
    await expect(frame).toHaveCount(0);
    await expect(change).toBeVisible();
    await privacy.close();
});

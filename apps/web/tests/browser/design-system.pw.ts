import { expect, test } from "@playwright/test";
import { checkPage } from "./accessibility";

test("the component gallery uses real theme, selection and rating controls", async ({
    page,
}) => {
    test.skip(
        process.env.MELOLIST_UI_PRODUCTION === "1",
        "Development gallery",
    );
    await page.setViewportSize({ width: 320, height: 710 });
    await page.goto("/design-system");
    await expect(
        page.getByRole("heading", { name: "Design system", level: 1 }),
    ).toBeVisible();
    await checkPage(page);
    await page.getByRole("radio", { name: "Dark" }).check();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const controls = page.getByRole("group", { name: "Example state" });
    await controls.getByText("Error", { exact: true }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
        "Couldn’t load your library.",
    );
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(controls.getByText("Loaded", { exact: true })).toHaveAttribute(
        "aria-pressed",
        "true",
    );
    const list = page.getByRole("button", { name: "List view" });
    await list.click();
    await expect(list).toHaveAttribute("aria-pressed", "true");
    const rating = page.getByRole("button", { name: /Edit album rating/ });
    await rating.click();
    const modal = page.getByRole("dialog", { name: "Your rating" });
    await modal.getByLabel("Rating", { exact: true }).fill("9,3");
    await modal.getByRole("button", { name: "Save rating" }).click();
    await expect(rating).toBeFocused();
    await expect(rating).toContainText("9.3");
    const note = page.getByRole("button", { name: "Add note" });
    await note.click();
    const field = page.getByLabel("Private note");
    await expect(field).toBeFocused();
    await field.fill("x".repeat(81));
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAccessibleDescription(/80 characters/);
    await expect(
        page.getByRole("button", { name: "Save note" }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    const discard = page.getByRole("dialog", { name: "Discard note changes?" });
    await expect(
        discard.getByRole("button", { name: "Keep editing" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(field).toHaveValue("x".repeat(81));
    await page.keyboard.press("Escape");
    await discard.getByRole("button", { name: "Discard changes" }).click();
    await expect(note).toBeFocused();
    await page.getByText("Type, spacing and shape", { exact: true }).click();
    await expect(page.getByText("--text-page", { exact: true })).toBeVisible();
    await expect(page.getByText("--spacing-4", { exact: true })).toBeVisible();
    await expect(
        page.getByText("--radius-cover", { exact: true }),
    ).toBeVisible();
    // The sticky header can cover earlier swatches after scrolling down.
    // Tab back to the previous row and verify its full target clears the bar.
    const palette = page.getByRole("group", { name: "Color roles" });
    await palette.getByRole("button", { name: "line", exact: true }).focus();
    await page.keyboard.press("Shift+Tab");
    const danger = palette.getByRole("button", { name: "danger", exact: true });
    await expect(danger).toBeFocused();
    const bar = page.getByRole("banner");
    await expect
        .poll(async () => (await danger.boundingBox())!.y)
        .toBeGreaterThanOrEqual((await bar.boundingBox())!.height);
    await page
        .getByText("Type, spacing and shape", { exact: true })
        .evaluate((el) => el.scrollIntoView({ block: "start" }));
    await checkPage(page);
    await page.setViewportSize({ width: 1440, height: 960 });
    await checkPage(page);
});

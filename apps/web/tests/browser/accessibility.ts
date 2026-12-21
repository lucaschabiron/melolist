import { expect, type Page } from "@playwright/test";
import axe from "axe-core";

export async function checkPage(page: Page) {
    await expect(page).toHaveTitle(/\S/);
    await page.evaluate(() => document.fonts.ready);
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    expect(
        await page
            .locator("html")
            .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
    await page.addScriptTag({ content: axe.source });
    const violations = await page.evaluate(async () => {
        const checks = (window as Window & { axe?: typeof axe }).axe;
        if (!checks) throw new Error("axe-core did not load.");
        const { violations } = await checks.run(document, {
            runOnly: {
                type: "tag",
                values: [
                    "wcag2a",
                    "wcag2aa",
                    "wcag21a",
                    "wcag21aa",
                    "wcag22aa",
                    "best-practice",
                ],
            },
            resultTypes: ["violations"],
        });
        return violations.map(({ id, nodes }) => [
            id,
            nodes.slice(0, 3).map((n) => [n.target, n.failureSummary]),
        ]);
    });
    expect(violations).toEqual([]);
}

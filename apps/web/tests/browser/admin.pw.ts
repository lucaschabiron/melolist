import { expect, test, type Page } from "@playwright/test";
import { checkPage } from "./accessibility";
import { TOTP } from "otpauth";

const email = process.env.MELOLIST_UI_EMAIL;
const password = process.env.MELOLIST_UI_PASSWORD;
const other = process.env.MELOLIST_UI_OTHER_EMAIL;
test.skip(
    !process.env.MELOLIST_UI_ADMIN || !email || !password,
    "Requires the isolated owner fixture.",
);

async function signIn(page: Page, account: string) {
    await page.route("https://stats.example.invalid/api/send", (route) =>
        route.fulfill({
            json: {},
            headers: {
                "access-control-allow-origin": "*",
                "access-control-allow-headers": "content-type",
            },
        }),
    );
    await page.goto("/login");
    await page.getByLabel("Email or username").fill(account);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Open profile menu" }).waitFor();
}

test("guests and other members cannot open the report", async ({ page }) => {
    test.skip(
        !other,
        "Requires a second local member with the fixture password.",
    );
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login/);
    await signIn(page, other!);
    await page.goto("/settings");
    await expect(
        page.getByRole("link", { name: "Admin analytics" }),
    ).toHaveCount(0);
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Analytics" })).toHaveCount(
        0,
    );
    await expect(
        page.getByText("Streaming clicks", { exact: true }),
    ).toHaveCount(0);
});

test("the owner can follow a catalog view into its journey by keyboard", async ({
    page,
}) => {
    await signIn(page, email!);
    const collected = page.waitForRequest(
        (r) =>
            r.method() === "POST" &&
            r.url().endsWith("/catalog/audience") &&
            r.postDataJSON().step === "/album",
    );
    await page.goto("/discover?q=After%20the%20Tide");
    await page
        .getByRole("link", { name: /After the Tide/i })
        .first()
        .press("Enter");
    const request = await collected;
    expect((await request.response())?.status()).toBe(204);
    expect(await request.headerValue("cookie")).toBeNull();
    expect(await request.headerValue("referer")).toBeNull();
    expect(request.postData()).not.toMatch(/After|Tide|@|q=|~|email|profile/i);
    await page.goto("/settings");
    await page.getByRole("link", { name: "Admin analytics" }).press("Enter");
    const secret = process.env.MELOLIST_UI_TOTP;
    if (!secret) throw new Error("Provide the disposable fixture's TOTP key.");
    const code = page.getByLabel("Authenticator code");
    await expect(code).toBeVisible();
    await expect(
        page.getByText("Streaming clicks", { exact: true }),
    ).toHaveCount(0);
    await checkPage(page);
    const totp = new TOTP({ secret });
    const valid = [-1, 0, 1, 2].map((n) =>
        totp.generate({ timestamp: Date.now() + n * 30000 }),
    );
    const invalid = ["000000", "111111", "222222", "333333", "444444"].find(
        (candidate) => !valid.includes(candidate),
    )!;
    await code.fill(invalid);
    await code.press("Enter");
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
        "Code invalid",
    );
    await code.fill(totp.generate());
    await code.press("Enter");
    await expect(
        page.getByRole("heading", { name: "Analytics" }),
    ).toBeVisible();
    await page
        .getByRole("link", { name: "Albums", exact: true })
        .press("Enter");
    await checkPage(page);
    await page.setViewportSize({ width: 320, height: 820 });
    await checkPage(page);
    await page
        .getByRole("link", { name: /Journeys for After the Tide/ })
        .first()
        .press("Enter");
    await expect(
        page.getByRole("heading", { name: /After the Tide/ }),
    ).toBeVisible();
    await expect(
        page.getByText("Album", { exact: true }).first(),
    ).toBeVisible();
    await checkPage(page);
    await page.getByLabel("Traffic").selectOption("standard");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/traffic=standard/);
    await page
        .getByRole("link", { name: "Members", exact: true })
        .press("Enter");
    await expect(
        page.getByRole("table", { name: "Daily activity" }),
    ).toBeVisible();
    await expect(page.getByRole("row")).toHaveCount(8);
    await expect(page.getByLabel("Traffic")).toHaveCount(0);
    await expect(page.getByRole("main")).not.toContainText("@");
    await checkPage(page);
    await page.getByLabel("Period").selectOption("1");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByRole("row")).toHaveCount(2);
    await page.setViewportSize({ width: 1280, height: 900 });
    await checkPage(page);
    await page.goto("/admin?kind=album&item=" + crypto.randomUUID());
    await expect(
        page.getByRole("heading", { name: "No journeys in this selection" }),
    ).toBeVisible();
    await checkPage(page);
    const anotherTab = await page.context().newPage();
    await anotherTab.goto("/admin?kind=members");
    await expect(
        anotherTab.getByRole("table", { name: "Daily activity" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Lock admin" }).press("Enter");
    await expect(code).toBeVisible();
    await expect(anotherTab.getByLabel("Authenticator code")).toBeVisible();
    await anotherTab.close();
    await page.goBack();
    await expect(code).toBeVisible();
    await expect(
        page.getByRole("navigation", { name: "Analytics reports" }),
    ).toHaveCount(0);
});

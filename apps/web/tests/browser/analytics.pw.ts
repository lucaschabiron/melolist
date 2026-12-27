import { expect, test, type Page } from "@playwright/test";

test.skip(
    !process.env.MELOLIST_UI_ANALYTICS,
    "Requires the isolated analytics build.",
);

async function collect(page: Page) {
    const hits: {
        type: string;
        payload: {
            name?: string;
            url?: string;
            data?: Record<string, string>;
            tag?: string;
        };
    }[] = [];
    await page.route(
        "https://stats.example.invalid/api/send",
        async (route) => {
            const request = route.request();
            if (request.method() === "POST") {
                expect(request.headers().referer).toBeUndefined();
                hits.push(request.postDataJSON());
            }
            await route.fulfill({
                json: {},
                headers: {
                    "access-control-allow-origin": "*",
                    "access-control-allow-headers": "content-type",
                },
            });
        },
    );
    return {
        hits,
        names: () => hits.map((h) => h.payload.name).filter(Boolean),
    };
}

test("A visitor searches, opens an album and starts signing up without leaking query or form values", async ({
    page,
}) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { hits, names } = await collect(page);
    await page.route("**/catalog/public/listen/**", (route) =>
        route.fulfill({ json: {} }),
    );
    await page.goto("/discover");
    const box = page.getByRole("searchbox");
    await expect.poll(() => hits.length).toBeGreaterThan(0);
    await box.fill("After the Tide");
    await box.press("Enter");
    await page
        .getByRole("link", { name: /After the Tide/i })
        .first()
        .press("Enter");
    await page.getByRole("button", { name: "Listen on", exact: true }).click();
    await expect.poll(names).toContain("streaming-opened");
    await page
        .context()
        .route("https://open.spotify.com/**", (route) => route.abort());
    await page.getByRole("link", { name: /on Spotify|in Spotify/ }).click();
    await expect.poll(names).toContain("streaming-clicked");
    expect(
        hits.find((h) => h.payload.name === "streaming-clicked")?.payload.data,
    ).toEqual({ kind: "album", provider: "spotify" });
    await page.getByRole("link", { name: "Join free" }).click();
    await page.getByLabel("Username").fill("neverrecordthis");
    await page
        .getByLabel("Email", { exact: true })
        .fill("visitor@example.invalid");
    await expect.poll(names).toContain("signup-started");
    expect(names()).toEqual([
        "search-submitted",
        "search-selected",
        "streaming-opened",
        "streaming-clicked",
        "signup-clicked",
        "signup-started",
    ]);
    expect(
        hits
            .filter((h) => h.type === "event" && !h.payload.name)
            .map((h) => h.payload.url),
    ).toEqual(["/discover", "/album"]);
    expect(JSON.stringify(hits)).not.toMatch(
        /after.the.tide|neverrecordthis|visitor@|\?|~|next=|edition=/i,
    );
    expect(hits.every((h) => h.payload.tag === "automated")).toBe(true);
});

test("Empty results are measured separately from searches and never contain the term", async ({
    page,
}) => {
    const { hits, names } = await collect(page);
    await page.goto("/discover");
    await expect.poll(() => hits.length).toBeGreaterThan(0);
    const field = page.getByRole("searchbox");
    await field.fill("nothingshouldmatchthis");
    await field.press("Enter");
    await expect.poll(names).toEqual(["search-submitted", "search-empty"]);
    expect(JSON.stringify(hits)).not.toContain("nothingshouldmatchthis");
});

for (const control of ["globalPrivacyControl", "doNotTrack"]) {
    test(
        control + " disables views, actions and session properties",
        async ({ page }) => {
            await page.addInitScript(
                (key) =>
                    Object.defineProperty(navigator, key, {
                        value: key === "doNotTrack" ? "1" : true,
                    }),
                control,
            );
            const { hits } = await collect(page);
            const audience: string[] = [];
            page.on("request", (request) => {
                if (request.url().endsWith("/catalog/audience"))
                    audience.push(request.method());
            });
            await page.goto("/discover");
            await expect(page.getByRole("searchbox")).toBeVisible();
            await page.goto("/signup");
            await page.getByLabel("Username").fill("neverrecordthis");
            await page.getByRole("link", { name: "Sign in" }).click();
            await expect(page.getByLabel("Email or username")).toBeEnabled();
            expect(hits).toHaveLength(0);
            expect(audience).toHaveLength(0);
        },
    );
}

test("A member can choose a quick search result by keyboard and open a rating", async ({
    page,
}) => {
    const { MELOLIST_UI_EMAIL: email, MELOLIST_UI_PASSWORD: password } =
        process.env;
    test.skip(!email || !password, "Requires a local test account.");
    const { names, hits } = await collect(page);
    await page.goto("/login");
    await page.getByLabel("Email or username").fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Open profile menu" }).waitFor();
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Search MeloList" });
    await dialog.getByRole("searchbox").fill("After the Tide");
    await dialog
        .getByRole("link", { name: /After the Tide/i })
        .first()
        .waitFor();
    await dialog.getByRole("searchbox").press("Enter");
    await page
        .getByRole("button", { name: /Rate album|Edit album rating/i })
        .click();
    await expect.poll(names).toContain("rating-started");
    expect(names()).toEqual([
        "login-succeeded",
        "search-submitted",
        "search-selected",
        "rating-started",
    ]);
    expect(JSON.stringify(hits)).not.toContain(email);
    expect(JSON.stringify(hits)).not.toContain(password);
    expect(names()).not.toContain("album-rated");
    let successful = false;
    await page.route("**/users/me/library/release-groups/*", (route) => {
        if (route.request().method() !== "PUT") return route.continue();
        return successful
            ? route.fulfill({ json: { listenInserted: false } })
            : route.fulfill({ status: 503 });
    });
    await page.getByLabel("Rating", { exact: true }).fill("0");
    const save = page.getByRole("button", { name: "Save rating" });
    await save.click();
    await expect(
        page.getByText("Couldn’t save your rating. Try again."),
    ).toBeVisible();
    expect(names()).not.toContain("album-rated");
    successful = true;
    await save.click();
    await expect.poll(names).toContain("album-rated");
    expect(names()).not.toContain("listen-saved");
    expect(
        hits.find((h) => h.payload.name === "album-rated")?.payload.data,
    ).toBeUndefined();
});

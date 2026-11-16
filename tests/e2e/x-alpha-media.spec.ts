import { test, expect } from "@playwright/test";

// 1x1 PNG — enough to exercise the preview image and the shared-element viewer.
const PREVIEW_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Vf5AAAAAASUVORK5CYII=";

async function routePreview(page: import("@playwright/test").Page) {
  await page.route(
    (url) => url.pathname === "/api/preview",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          image: PREVIEW_PNG,
          description: "Fixture preview description",
        }),
      }),
  );
}

async function openFirstImage(page: import("@playwright/test").Page) {
  const image = page.locator(".link-card .source-image img").first();
  await expect(image).toBeVisible({ timeout: 15000 });
  await page.locator(".link-card .source-image").first().scrollIntoViewIfNeeded();
  const opener = page.getByRole("button", { name: "View image" }).first();
  await expect(opener).toBeVisible();
  return opener;
}

test("image viewer opens from a link-card image and Escape restores focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await routePreview(page);
  await page.goto("/");
  const opener = await openFirstImage(page);
  await opener.click();

  const dialog = page.getByRole("dialog", { name: "Image" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await expect(dialog.locator("img")).toHaveAttribute("src", PREVIEW_PNG);
  await expect(
    dialog.getByRole("button", { name: "Open link" }),
  ).toBeVisible();

  // A press on the image itself must not be treated as a backdrop tap.
  await dialog.locator("img").click();
  await expect(dialog).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("the caption still opens the article, not the viewer", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await routePreview(page);
  await page.goto("/");
  await openFirstImage(page);
  await expect(page.locator(".link-card").first()).toHaveAttribute(
    "href",
    /example\.test\/story/,
  );
  await page.locator(".link-card .source-caption").first().click();
  await expect(page.getByRole("dialog", { name: "Image" })).toHaveCount(0);
});

test("image viewer opens instantly with reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await routePreview(page);
  await page.goto("/");
  const opener = await openFirstImage(page);
  await opener.click();

  const dialog = page.getByRole("dialog", { name: "Image" });
  await expect(dialog).toBeVisible();
  const duration = await page
    .locator(".x-viewer-clip")
    .evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(duration.split(",")[0].trim()).toBe("0s");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("feed skeleton shows the avatar circle and media block while loading", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await page.route(
    (url) =>
      url.pathname === "/api/hn" && url.searchParams.get("feed") === "new",
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1800));
      await route.continue();
    },
  );
  const account = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/account",
  );
  await page.goto("/");
  await account;
  await page.getByRole("tab", { name: "New" }).click();

  const status = page.locator('[data-feed="new"] [role="status"]').first();
  await expect(status).toBeVisible();
  await expect(status).toHaveAttribute("aria-label", /Loading/);
  const avatar = status.locator(".x-sk-avatar").first(),
    media = status.locator(".x-sk-media").first();
  await expect(avatar).toBeVisible();
  await expect(media).toBeVisible();
  expect(await avatar.evaluate((el) => getComputedStyle(el).borderRadius)).toBe(
    "50%",
  );
  expect(
    await media.evaluate((el) => getComputedStyle(el).aspectRatio),
  ).toContain("16");
});

test("splash is hidden in a normal tab but carries the 1.2s hard cap", async ({
  page,
}) => {
  await page.goto("/");
  const splash = page.locator("#hacx-splash");
  await expect(splash).toBeHidden();
  const animation = await splash.evaluate((el) => {
    el.style.display = "grid";
    const style = getComputedStyle(el);
    return { name: style.animationName, duration: style.animationDuration };
  });
  expect(animation.name).toContain("hacx-splash-cap");
  expect(animation.duration).toBe("1.2s");
});

test("What's happening card shows the right title and Show more opens Explore", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "What's happening" }),
  ).toBeVisible();
  await expect(page.locator(".x-trend-row").first()).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByText("Explore more")).toHaveCount(0);
  const showMore = page.getByRole("button", { name: "Show more", exact: true });
  await expect(showMore).toBeVisible();
  expect(
    await showMore.evaluate((el) => getComputedStyle(el).color),
  ).toBe("rgb(29, 155, 240)");
  await showMore.click();
  await expect(page).toHaveURL(/view=explore/);
});

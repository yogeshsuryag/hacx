import { test, expect } from "@playwright/test";

// Round 19: link cards open the link (X); the old card image viewer is gone.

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
  await page.goto("/feed");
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

test("splash is hidden in a normal tab but carries the 1.98s hard cap", async ({
  page,
}) => {
  await page.goto("/feed");
  const splash = page.locator("#hacx-splash");
  await expect(splash).toBeHidden();
  const animation = await splash.evaluate((el) => {
    el.style.display = "grid";
    const style = getComputedStyle(el);
    return { name: style.animationName, duration: style.animationDuration };
  });
  expect(animation.name).toContain("hacx-splash-cap");
  expect(animation.duration).toBe("1.98s");
});

test("What's happening card shows the right title and Show more opens Explore", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/feed");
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

import { test, expect } from "@playwright/test";

// Round 19: link cards open the link (X); the old card image viewer is gone.

test("feed skeleton matches the feed rhythm with a 40px avatar and restrained bars", async ({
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
  const row = status.locator(".x-skeleton-row").first();
  const avatar = row.locator(".x-sk-avatar");
  await expect(avatar).toBeVisible();
  expect(await avatar.evaluate((el) => getComputedStyle(el).borderRadius)).toBe(
    "50%",
  );
  const geometry = await row.evaluate((el) => {
    const avatar = el.querySelector(".x-sk-avatar")!;
    const body = el.querySelector(".x-sk-body")!;
    const line = el.querySelector(".x-sk-line")!;
    const actions = el.querySelector(".x-sk-actions")!;
    const a = avatar.getBoundingClientRect();
    const b = body.getBoundingClientRect();
    const l = line.getBoundingClientRect();
    const rowStyle = getComputedStyle(el);
    const actionBoxes = Array.from(actions.children).map((child) =>
      child.getBoundingClientRect(),
    );
    return {
      avatar: { width: Math.round(a.width), height: Math.round(a.height) },
      gap: Math.round(b.left - a.right),
      padding: [
        Math.round(parseFloat(rowStyle.paddingTop)),
        Math.round(parseFloat(rowStyle.paddingLeft)),
      ],
      lineHeight: Math.round(l.height),
      actionCount: actionBoxes.length,
      actionsHeight: Math.round(actions.getBoundingClientRect().height),
      actionWidths: actionBoxes.map((box) => Math.round(box.width)),
      actionBarsHeight: actionBoxes.map((box) => Math.round(box.height)),
    };
  });
  expect(geometry.avatar).toEqual({ width: 40, height: 40 });
  expect(geometry.gap).toBe(12);
  expect(geometry.padding).toEqual([12, 16]);
  expect(geometry.lineHeight).toBeLessThanOrEqual(14);
  expect(geometry.actionCount).toBe(4);
  expect(geometry.actionsHeight).toBe(44);
  expect(Math.min(...geometry.actionWidths)).toBeGreaterThanOrEqual(16);
  expect(Math.max(...geometry.actionWidths)).toBeLessThanOrEqual(40);
  expect(geometry.actionBarsHeight.every((height) => height <= 14)).toBe(true);
  await expect(status.locator(".x-sk-media")).toHaveCount(0);

  const firstLine = row.locator(".x-sk-line").first();
  expect(
    await firstLine.evaluate(
      (el) => getComputedStyle(el, "::after").animationName,
    ),
  ).toBe("x-skeleton-shimmer");
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await firstLine.evaluate(
      (el) => getComputedStyle(el, "::after").animationName,
    ),
  ).toBe("none");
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

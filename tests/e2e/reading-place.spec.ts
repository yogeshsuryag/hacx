import { test, expect, type Page } from "@playwright/test";

const url = "/feed?view=reader&article=1987";
const reader = '.screen-motion[data-active="true"] .x-article';
const placeKey = "hacx-reading-position:guest";
const position = (page: Page) => page.evaluate(key => JSON.parse(localStorage.getItem(key) || "[]")[0]?.block, placeKey);

test.use({ viewport: { width: 390, height: 844 } });

test("contents jumps to the heading, respects keyboard dismissal and returns to the beginning", async ({ page }) => {
  await page.goto(url);
  const article = page.locator(reader);
  const trigger = article.getByRole("button", { name: "Article contents" });
  await expect(trigger).toBeVisible({ timeout: 15000 });
  // A typography change re-renders the reader while the contents menu is idle.
  const settings = article.getByRole("button", { name: "Text settings" });
  await settings.click();
  await article.getByRole("button", { name: "Serif" }).click();
  await settings.click();
  await trigger.click();
  await page.keyboard.press("ArrowDown");
  await expect(article.getByRole("menuitem", { name: "Beginning" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  const heading = article.locator(".reader-content h2");
  await article.getByRole("menuitem", { name: "Why the measure matters" }).click();
  await expect(heading).toBeFocused();
  await expect(trigger).toContainText("Why the measure matters");
  expect(Math.round((await heading.boundingBox())!.y)).toBeGreaterThanOrEqual(51);
  await trigger.click();
  await article.getByRole("menuitem", { name: "Beginning" }).click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test("reopening on a different width resumes the same paragraph and finishing clears the saved place", async ({ page }) => {
  await page.goto(url);
  const article = page.locator(reader);
  const p = article.locator(".reader-content p").nth(7);
  await expect(p).toBeVisible();
  await p.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top + 12));
  await expect.poll(() => position(page)).toBe(8);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/feed");
  await page.goto(url);
  const resume = article.getByRole("button", { name: /Resume reading/ });
  await expect(resume).toBeVisible();
  await resume.click();
  await expect(p).toBeFocused();
  const box = (await p.boundingBox())!;
  expect(box.y).toBeLessThan(55);
  expect(box.y + box.height).toBeGreaterThan(55);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect.poll(() => position(page)).toBeUndefined();
  await page.reload();
  await expect(article.getByRole("button", { name: "Article contents" })).toBeVisible();
  await expect(resume).toHaveCount(0);
});

test("hidden readers ignore other screens' scroll events and malformed saved places", async ({ page }) => {
  await page.addInitScript(key => localStorage.setItem(key, '[{"id":1987,"block":-1}]'), placeKey);
  await page.goto("/feed?post=1987");
  await page.locator(".story-detail .x-card-large").click();
  await page.locator(reader + " .reader-content p").nth(4).evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top));
  await expect.poll(() => position(page)).toBe(4);
  await page.locator(reader).getByRole("button", { name: "Back to post" }).click();
  await expect(page.locator('[data-active="true"] .story-detail')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.goForward();
  await expect(page.locator(reader + " .reader-content p").nth(4)).toBeInViewport();
  await expect.poll(() => position(page)).toBe(4);
});

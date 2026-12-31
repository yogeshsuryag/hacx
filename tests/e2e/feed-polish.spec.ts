import { expect, test } from "@playwright/test";

const current = '.home-feed-pane[data-pane="current"]';

test.beforeEach(async ({ page }) => {
  // Keep card classification independent of the dev server's cold fetch timeout.
  await page.route("**/api/preview?id=1987", route => route.fulfill({ json: {
    kind: "article", site: "example.test", title: "Long read fixture essay",
    description: "A preview of the long read.",
  } }));
  await page.route("**/api/preview?id=1991", route => route.fulfill({ json: {
    kind: "link", site: "quantamagazine.org",
  } }));
});

test("a narrow feed shows a single headline and a single, tappable source domain", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("hacx-preferences", JSON.stringify({ compact: false })));
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/feed");
  const article = page.locator(current + ' .story[data-item-id="1987"]');
  await expect(article.locator(".x-card-large")).toBeVisible({ timeout: 15000 });
  expect((await article.innerText()).match(/Long read fixture essay/g)).toHaveLength(1);
  const source = page.locator(current + ' .story[data-item-id="1991"] .x-card');
  await expect(source).toHaveAccessibleName("quantamagazine.org");
  const box = (await source.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeLessThanOrEqual(48);
  await source.focus();
  await expect(source).toBeFocused();
});

test("fresh feed defaults to compact and keeps the reader link without the article excerpt", async ({ page }) => {
  await page.goto("/feed");
  const card = page.locator(current + ' .story[data-item-id="1987"] [data-kind="article"]');
  await expect(card).toBeVisible({ timeout: 15000 });
  await expect(page.locator(".app-shell")).toHaveClass(/compact/);
  await expect(card.locator(".x-card-excerpt")).toBeHidden();
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".reader-screen")).toBeVisible();
});

test("a failed trending request offers a working retry", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.route("**/api/hn?feed=top", route => route.fulfill({ status: 503, json: { error: "Unavailable" } }), { times: 1 });
  await page.goto("/feed");
  const rail = page.locator(".x-whats-happening");
  await rail.getByRole("button", { name: "Retry" }).click({ timeout: 9000 });
  await expect(rail.locator(".x-trend-row").first()).toBeVisible();
});

test("a publisher headline variation does not compete with the story and excerpt", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("hacx-preferences", JSON.stringify({ compact: false })));
  await page.route("**/api/preview?id=1987", route => route.fulfill({ json: {
    kind: "article", site: "example.test", title: "A long read fixture essay | Example",
    description: "New details about the subject.", words: 880,
  } }));
  await page.goto("/feed");
  const story = page.locator(current + ' .story[data-item-id="1987"]');
  await expect(story.locator(".story-title")).toHaveText("Long read fixture essay", { timeout: 15000 });
  await expect(story.locator(".x-card-excerpt")).toHaveText("New details about the subject.", { timeout: 15000 });
  await expect(story.locator(".x-card-title")).toHaveCount(0);
  await expect(story.locator(".x-card")).toHaveAccessibleName(/A long read fixture essay .*Example .*example.test .*4 min read/);
});

test("a context menu suppresses the trailing touch click but allows keyboard activation", async ({ page }) => {
  await page.goto("/feed?post=1987");
  const card = page.locator(".story-detail .x-card-large");
  await expect(card).toBeVisible();
  await card.dispatchEvent("contextmenu");
  expect(await card.evaluate(el => el.dispatchEvent(new MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1,
  })))).toBe(false);
  await expect(page).toHaveURL(/post=1987/);
  await card.dispatchEvent("contextmenu");
  await card.press("Enter");
  await expect(page.locator(".reader-screen")).toBeVisible();
});

import { test, expect, type Locator, type Page } from "@playwright/test";

const readerUrl = "/feed?view=reader&article=1987";
const activeReader = '.screen-motion[data-active="true"] .x-article';
const hlKey = "hacx-reader-highlights:guest";
const offlineKey = "hacx-offline-reading-v1";
const quoteNeedle = "people finish long pieces when the type is large";
const secondNeedle = "nothing moves while they read";

function fixtureArticle() {
  const para = (n: number) =>
    `<p>Paragraph ${n} of the long read fixture. Engineers who build reading tools keep rediscovering that people finish long pieces when the type is large, the measure is narrow and nothing moves while they read.</p>`;
  return {
    title: "Long read fixture essay",
    author: "Ada Fixture",
    site: "example.com",
    url: "https://example.com/long-read",
    words: 680,
    content: Array.from({ length: 10 }, (_, i) => (i === 4 ? "<h2>Why the measure matters</h2>" : "") + para(i + 1)).join(""),
  };
}

async function blockExternal(page: Page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1(?::|\/)|localhost(?::|\/))/i, route => route.abort());
}

async function openReader(page: Page) {
  await blockExternal(page);
  await page.route("**/api/reader?*", route => route.fulfill({ json: fixtureArticle() }));
  await page.goto(readerUrl);
  const article = page.locator(activeReader);
  await expect(article.locator(".reader-content")).toBeVisible({ timeout: 15000 });
  return article;
}

async function selectBodyText(article: Locator, needle: string) {
  const selected = await article.locator(".reader-content p").evaluateAll((els, target) => {
    for (const el of els) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const idx = (node.textContent || "").indexOf(target);
        if (idx < 0) continue;
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + target.length);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        el.scrollIntoView({ block: "center", behavior: "instant" });
        document.dispatchEvent(new Event("selectionchange"));
        return true;
      }
    }
    return false;
  }, needle);
  expect(selected).toBe(true);
}

test.use({ viewport: { width: 390, height: 844 } });

test("ReaderHighlights mounts in article-toprow, persists across reload, cancels removal, and reports errors", async ({ page }) => {
  const article = await openReader(page);
  const toprow = article.locator(".article-toprow");
  const trigger = toprow.getByRole("button", { name: /^Highlights/ });
  await expect(trigger).toBeVisible();
  expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  await selectBodyText(article, quoteNeedle);
  const bar = page.getByRole("toolbar", { name: "Selection" });
  await expect(bar).toBeVisible();
  const hlBtn = bar.getByRole("button", { name: "Highlight" });
  const quoteBtn = bar.getByRole("button", { name: /Quote/i });
  await expect(hlBtn).toBeVisible();
  await expect(quoteBtn).toBeVisible();
  const hlBox = (await hlBtn.boundingBox())!;
  const qBox = (await quoteBtn.boundingBox())!;
  expect(Math.abs((hlBox.y + hlBox.height / 2) - (qBox.y + qBox.height / 2))).toBeLessThan(8);

  await hlBtn.click();
  await expect(trigger).toHaveAccessibleName("Highlights (1)");
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key) || "[]"), hlKey);
  expect(saved).toHaveLength(1);
  expect(saved[0].anchor.exact).toContain(quoteNeedle);

  await page.reload();
  await expect(article.locator(".reader-content")).toBeVisible({ timeout: 15000 });
  await expect(trigger).toHaveAccessibleName("Highlights (1)");

  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Highlights" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".rh-quote")).toContainText(quoteNeedle);

  await dialog.getByRole("button", { name: "Remove highlight" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog.locator(".rh-quote")).toContainText(quoteNeedle);

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();

  // Simulated quota failure surfaces an actionable alert without losing existing highlights.
  await page.evaluate(key => {
    const orig = Storage.prototype.setItem;
    (window as unknown as { __origSetItem?: typeof orig }).__origSetItem = orig;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === key) throw new DOMException("Quota exceeded", "QuotaExceededError");
      return orig.call(this, k, v);
    };
  }, hlKey);
  await selectBodyText(article, secondNeedle);
  await bar.getByRole("button", { name: "Highlight" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Could not save highlight on this device." })).toBeVisible();
  await page.evaluate(() => {
    const w = window as unknown as { __origSetItem?: typeof Storage.prototype.setItem };
    if (w.__origSetItem) Storage.prototype.setItem = w.__origSetItem;
  });
  await expect(trigger).toHaveAccessibleName("Highlights (1)");
});

test("QuoteCard opens from selected text beside Highlight with attribution and closes on Escape", async ({ page }) => {
  const article = await openReader(page);
  await selectBodyText(article, quoteNeedle);
  const bar = page.getByRole("toolbar", { name: "Selection" });
  await expect(bar.getByRole("button", { name: "Highlight" })).toBeVisible();
  await bar.getByRole("button", { name: /Quote/i }).click();

  const dialog = page.getByRole("dialog", { name: "Share quote" });
  await expect(dialog).toBeVisible();
  const preview = dialog.locator(".quote-preview-img");
  await expect(preview).toBeVisible();
  const alt = (await preview.getAttribute("alt")) || "";
  expect(alt).toContain(quoteNeedle);
  expect(alt).toContain("Ada Fixture");
  expect(alt).toContain("Long read fixture essay");

  const lightBtn = dialog.getByRole("button", { name: "Light" });
  await lightBtn.click();
  await expect(lightBtn).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("SaveOfflineButton saves locally, restores when /api/reader fails on reload, and removes cleanly", async ({ page }) => {
  const article = await openReader(page);
  const saveBtn = article.getByRole("button", { name: "Save article offline" });
  await expect(saveBtn).toBeVisible();
  expect((await saveBtn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await saveBtn.click();

  const removeBtn = article.getByRole("button", { name: "Remove offline copy" });
  await expect(removeBtn).toBeVisible();
  const stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key) || "null"), offlineKey);
  expect(stored?.v).toBe(1);
  expect(stored?.entries?.some((e: { id: number; url: string; content: string }) =>
    e.id === 1987 && e.url === "https://example.com/long-read" && e.content.includes(quoteNeedle)
  )).toBe(true);

  await page.unroute("**/api/reader?*");
  await page.route("**/api/reader?*", route => route.abort("failed"));
  await page.reload();
  await expect(article.locator(".reader-content")).toBeVisible({ timeout: 15000 });
  await expect(article.locator(".reader-content")).toContainText(quoteNeedle);
  await expect(removeBtn).toBeVisible();

  await removeBtn.click();
  await expect(article.getByRole("button", { name: "Save article offline" })).toBeVisible();
  const afterRemove = await page.evaluate(key => JSON.parse(localStorage.getItem(key) || "null"), offlineKey);
  expect(afterRemove?.entries?.some((e: { id: number }) => e.id === 1987) ?? false).toBe(false);
});

test("Bookmarks reopens offline articles and jumps to private highlights at 320px", async ({ page }) => {
  await page.setViewportSize({width: 320, height: 730});
  const reader = await openReader(page);
  await reader.getByRole("button", {name:"Save article offline"}).click();
  await expect(reader.getByRole("button", {name:"Remove offline copy"})).toBeVisible();
  await selectBodyText(reader, quoteNeedle);
  await page.getByRole("toolbar", {name:"Selection"}).getByRole("button", {name:"Highlight"}).click();
  await expect(reader.getByRole("button", {name:/Highlights.*1/})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.goto("/feed");
  await expect(page.locator(".home-feed-pane[data-pane=current] article.story").first()).toBeVisible();
  await page.locator(".mobile-nav").getByRole("button", {name:"Bookmarks"}).click();
  const library = page.locator(".reading-library");
  await library.getByRole("tab", {name:"Offline"}).click();
  await expect(library.locator(".offline-open")).toBeVisible();
  await page.route("**/api/reader?*", r => r.abort());
  await library.locator(".offline-open").click();
  await expect(reader.locator(".reader-content")).toContainText(quoteNeedle);
  await reader.getByRole("button", {name:"Back to post"}).click();
  await expect(library.locator(".offline-open")).toBeVisible();
  await library.getByRole("tab", {name:"Highlights"}).click();
  await library.getByRole("button", {name:"Jump"}).click();
  await expect(reader.locator(".reader-content")).toContainText(quoteNeedle);
});

import { test, expect, type Page } from "@playwright/test";

const readerUrl = "/feed?view=reader&article=1987";
const activeReader = '.screen-motion[data-active="true"] .x-article';

const TALL_IMAGE_DATA_URL =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='1800'%3E%3Crect width='600' height='1800' fill='%23ef622d'/%3E%3C/svg%3E";

function longArticlePayload() {
  const sections = [
    { heading: "Foundations of layout", level: 2 },
    { heading: "Measuring wide code blocks", level: 3 },
    { heading: "Nested subsection notes", level: 4 },
    { heading: "Images and tall media", level: 2 },
    { heading: "Keyboard navigation", level: 2 },
    { heading: "Resizing across devices", level: 2 },
    { heading: "Typography and contrast", level: 2 },
    { heading: "Closing thoughts", level: 2 },
  ];
  const para = (n: number) =>
    `<p>Section paragraph ${n} with calm prose and a long unbreakable token <code>VERY_LONG_CONFIGURATION_IDENTIFIER_WITHOUT_SPACES_${"X".repeat(48)}</code> alongside a link <a href="https://example.test/${"segment/".repeat(10)}">https://example.test/${"segment/".repeat(10)}</a> so narrow phones wrap gracefully without overflowing.</p>`;
  const body = sections
    .map((sec, idx) => {
      const h = `<h${sec.level}>${sec.heading}</h${sec.level}>`;
      const extra =
        idx === 1
          ? `<pre><code>${"const veryLongConfigurationValue = 'example_value_without_wrapping_".repeat(3)}';\n</code></pre>`
          : idx === 3
            ? `<figure><img src="${TALL_IMAGE_DATA_URL}" alt="Tall fixture diagram"><figcaption>Caption with https://example.test/${"very-long-caption-path/".repeat(6)}</figcaption></figure><blockquote><p>Outer quote text that stays legible in both themes.</p><blockquote><p>Nested quote text that keeps room on narrow phones.</p></blockquote></blockquote>`
            : "";
      return `${h}${para(idx * 2 + 1)}${extra}${para(idx * 2 + 2)}`;
    })
    .join("");
  return {
    title: "Comfort and resilience in long-form reading",
    author: "Ada Fixture with a Remarkably Long Byline",
    site: "engineering-blog.very-long-subdomain.example.test",
    url: "https://engineering-blog.very-long-subdomain.example.test/comfort-in-long-form-reading",
    words: 1120,
    content: body,
  };
}

async function openMockedReader(page: Page) {
  const payload = longArticlePayload();
  await page.route("**/api/reader?*", route => route.fulfill({ json: payload }));
  await page.goto(readerUrl);
  const article = page.locator(activeReader);
  await expect(article.locator(".reader-content")).toBeVisible({ timeout: 15000 });
  return article;
}

test("contents and text settings never overlap, survive edge taps, and stay inside a 320px viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const article = await openMockedReader(page);

  const contents = article.getByRole("button", { name: /Article contents/ });
  const settings = article.getByRole("button", { name: "Text settings" });

  await contents.click();
  const menu = article.getByRole("menu", { name: "Article contents" });
  await expect(menu).toBeVisible();
  const menuBox = (await menu.boundingBox())!;
  expect(menuBox.x).toBeGreaterThanOrEqual(0);
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(320);

  await settings.click();
  const popover = article.getByRole("dialog", { name: "Text settings" });
  await expect(popover).toBeVisible();
  await expect(menu).toHaveCount(0);
  const popoverBox = (await popover.boundingBox())!;
  expect(popoverBox.x).toBeGreaterThanOrEqual(0);
  expect(popoverBox.x + popoverBox.width).toBeLessThanOrEqual(320);

  // Reach the maximum size boundary; popover stays open and Escape returns focus to Aa.
  const increase = popover.getByRole("button", { name: "Increase text size" });
  await increase.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(increase).toBeDisabled();
  await expect(popover).toBeVisible();
  await expect(popover.getByRole("status")).toContainText("XL");
  await page.keyboard.press("Escape");
  await expect(popover).toHaveCount(0);
  await expect(settings).toBeFocused();
});

test("contents menu renders hierarchy, supports Home/End keys, and reflects active section in its label", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const article = await openMockedReader(page);

  const contents = article.getByRole("button", { name: /Article contents/ });
  await contents.click();
  const menu = article.getByRole("menu", { name: "Article contents" });
  await expect(menu.getByRole("menuitem", { name: "Measuring wide code blocks" })).toHaveAttribute("data-level", "1");
  await expect(menu.getByRole("menuitem", { name: "Nested subsection notes" })).toHaveAttribute("data-level", "2");

  await page.keyboard.press("End");
  await expect(menu.getByRole("menuitem", { name: "Closing thoughts" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(menu.getByRole("menuitem", { name: "Beginning" })).toBeFocused();

  await menu.getByRole("menuitem", { name: "Keyboard navigation" }).click();
  const target = article.locator(".reader-content h2", { hasText: "Keyboard navigation" });
  await expect(target).toBeFocused();
  await expect(contents).toHaveAccessibleName("Article contents: Keyboard navigation");

  // Expanding text size right after jumping to a heading keeps it anchored below the toolbar.
  const beforeTop = (await target.boundingBox())!.y;
  const settings = article.getByRole("button", { name: "Text settings" });
  await settings.click();
  await article.getByRole("button", { name: "Increase text size" }).click();
  await expect.poll(async () => Math.abs((await target.boundingBox())!.y - beforeTop)).toBeLessThan(6);
  await page.keyboard.press("Escape");
});

test("long code, domains, tokens, and tall images never cause horizontal page overflow", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const article = await openMockedReader(page);
  for (const size of [{ width: 320, height: 640 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(size);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), {
      message: `page overflow at ${size.width}px`,
    }).toBeLessThanOrEqual(0);

    const pre = article.locator(".reader-content pre").first();
    await expect(pre).toBeVisible();
    const preMetrics = await pre.evaluate(el => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      overflowX: getComputedStyle(el).overflowX,
    }));
    expect(preMetrics.overflowX).toBe("auto");
    expect(preMetrics.scrollWidth).toBeGreaterThan(preMetrics.clientWidth);

    const img = article.locator(".reader-content img").first();
    await expect(img).toBeVisible();
    const imgBox = (await img.boundingBox())!;
    expect(imgBox.height).toBeLessThanOrEqual(size.height * 0.76);
  }
});

test("resizing the viewport keeps the current paragraph in view and opening the post sheet closes reader menus", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  const article = await openMockedReader(page);

  const heading = article.locator(".reader-content h2", { hasText: "Images and tall media" });
  await heading.evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 60));
  await expect.poll(async () => (await heading.boundingBox())!.y).toBeGreaterThanOrEqual(0);
  await expect.poll(async () => (await heading.boundingBox())!.y).toBeLessThan(120);

  await expect(article.getByRole("button", { name: /Article contents/ })).toHaveAccessibleName(/Images and tall media/);
  await page.setViewportSize({ width: 320, height: 720 });
  await expect.poll(async () => {
    const box = await heading.boundingBox();
    return !!box && box.y >= -4 && box.y < 140;
  }).toBe(true);

  const contents = article.getByRole("button", { name: /Article contents/ });
  await contents.click();
  await expect(article.getByRole("menu", { name: "Article contents" })).toBeVisible();
  await article.locator(".post-sheet").getByRole("button", { name: "Open post" }).click();
  await expect(article.locator(".post-sheet")).toHaveAttribute("data-peek", "open");
  await expect(article.getByRole("menu", { name: "Article contents" })).toHaveCount(0);
});

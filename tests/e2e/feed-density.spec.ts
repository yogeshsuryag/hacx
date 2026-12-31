import { expect, test } from "@playwright/test";

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`bare link feed density and targets at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.route("**/api/preview?id=1991", route => route.fulfill({ json: {
      kind: "link", site: "quantamagazine.org",
    } }));
    await page.goto("/feed");
    const story = page.locator('.home-feed-pane[data-pane="current"] .story[data-item-id="1991"]');
    const source = story.locator(".x-card-source");
    await expect(source).toBeVisible({ timeout: 15000 });
    await story.scrollIntoViewIfNeeded();

    const geometry = await story.evaluate(el => {
      const rect = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
      const cell = el.getBoundingClientRect();
      const meta = rect(".story-meta");
      const title = rect(".story-title");
      const source = rect(".x-card-source");
      const menu = rect(".story-menu .icon-button");
      const actions = [...el.querySelectorAll(".story-actions button")].map(node => node.getBoundingClientRect());
      const titleStyle = getComputedStyle(el.querySelector(".story-title")!);
      return {
        height: cell.height, metaBottom: meta.bottom, titleTop: title.top,
        titleFont: titleStyle.fontSize, titleLine: titleStyle.lineHeight,
        source: { top: source.top, bottom: source.bottom, width: source.width, height: source.height },
        menu: { top: menu.top - cell.top, right: cell.right - menu.right, width: menu.width, height: menu.height },
        actions: actions.map(box => ({ top: box.top, left: box.left, right: box.right, width: box.width, height: box.height })),
      };
    });
    expect(geometry.height).toBeGreaterThanOrEqual(135);
    expect(geometry.height).toBeLessThanOrEqual(147);
    expect(geometry.titleTop - geometry.metaBottom).toBe(0);
    expect(geometry.titleFont).toBe("15px");
    expect(geometry.titleLine).toBe("20px");
    expect(geometry.source.width).toBeGreaterThanOrEqual(44);
    expect(geometry.source.height).toBeGreaterThanOrEqual(44);
    expect(geometry.menu.top).toBeGreaterThanOrEqual(0);
    expect(geometry.menu.right).toBeGreaterThanOrEqual(0);
    expect(geometry.menu.width).toBeGreaterThanOrEqual(44);
    expect(geometry.menu.height).toBeGreaterThanOrEqual(44);
    for (const [index, action] of geometry.actions.entries()) {
      expect(action.width).toBeGreaterThanOrEqual(44);
      expect(action.height).toBeGreaterThanOrEqual(44);
      expect(action.top).toBeGreaterThanOrEqual(geometry.source.bottom - 0.5);
      if (index) expect(action.left).toBeGreaterThanOrEqual(geometry.actions[index - 1].right - 0.5);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

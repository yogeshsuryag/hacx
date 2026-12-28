import { test, expect, type Locator, type Page } from "@playwright/test";

const BLOCKED_HN_HOSTS = new Set(["news.ycombinator.com", "hacker-news.firebaseio.com", "hn.algolia.com"]);
const ALL_HOME_TABS = ["foryou", "new", "top", "ask", "show", "job"];
const PAGE_SIZE = 24;

type MockItem = {
  id: number;
  type: "story" | "job";
  by: string;
  title: string;
  text?: string;
  url?: string;
  score: number;
  descendants: number;
  time: number;
  kids: number[];
};

type SectionFeed = "show" | "ask" | "job";

type SectionConfig = {
  feed: SectionFeed;
  tabLabel: "Show" | "Ask" | "Jobs";
  groupName: "Sort Show" | "Sort Ask" | "Sort Jobs";
  baseId: number;
  baseTime: number;
  prefix: string;
  type: "story" | "job";
  withUrl: boolean;
};

type SectionDataset = SectionConfig & {
  items: MockItem[];
  pages: MockItem[][];
  byId: Map<number, MockItem>;
  hnIds: number[];
  topPrefix: number[];
  winnerId: number;
};

const SECTION_CONFIGS: SectionConfig[] = [
  { feed: "show", tabLabel: "Show", groupName: "Sort Show", baseId: 71000, baseTime: 1712000000, prefix: "Show HN", type: "story", withUrl: true },
  { feed: "ask", tabLabel: "Ask", groupName: "Sort Ask", baseId: 72000, baseTime: 1712100000, prefix: "Ask HN", type: "story", withUrl: false },
  { feed: "job", tabLabel: "Jobs", groupName: "Sort Jobs", baseId: 73000, baseTime: 1712200000, prefix: "Jobs", type: "job", withUrl: true },
];

function compareTop(a: MockItem, b: MockItem): number {
  return (b.score - a.score) || (b.time - a.time) || (b.id - a.id);
}

function buildSection(config: SectionConfig): SectionDataset {
  const makeItem = (id: number, title: string, score: number, time: number): MockItem => ({
    id,
    type: config.type,
    by: "fixture",
    title: `${config.prefix}: ${title}`,
    score,
    descendants: config.type === "job" ? 0 : 2,
    time,
    kids: [],
    ...(config.withUrl ? { url: `https://example.test/${config.feed}/${id}` } : { text: "<p>Fixture section item.</p>" }),
  });

  const items = Array.from({ length: 28 }, (_, i) =>
    makeItem(config.baseId + 100 + i, `Item ${i + 1}`, 40 - i, config.baseTime - 1000 - i),
  );

  const newerSameScoreLowId = config.baseId + 210;
  const olderSameScoreHighId = config.baseId + 290;
  const sameTimeLowId = config.baseId + 310;
  const sameTimeHighId = config.baseId + 320;
  const page0HighId = config.baseId + 400;
  const winnerId = config.baseId + 999;

  // Tie-break fixtures live on page 0 out of score order; winner sits on page 2 with an older timestamp.
  items[2] = makeItem(newerSameScoreLowId, "Tie score newer time", 150, config.baseTime + 100);
  items[7] = makeItem(olderSameScoreHighId, "Tie score older time", 150, config.baseTime + 50);
  items[11] = makeItem(sameTimeLowId, "Tie time lower id", 120, config.baseTime + 20);
  items[16] = makeItem(sameTimeHighId, "Tie time higher id", 120, config.baseTime + 20);
  items[19] = makeItem(page0HighId, "Page 1 high score", 200, config.baseTime);
  items[25] = makeItem(winnerId, "Page 2 winner", 999, config.baseTime - 50);

  const pages = [items.slice(0, PAGE_SIZE), items.slice(PAGE_SIZE)];
  const byId = new Map(items.map((item) => [item.id, item]));
  const topPrefix = [winnerId, page0HighId, newerSameScoreLowId, olderSameScoreHighId, sameTimeHighId, sameTimeLowId];

  return {
    ...config,
    items,
    pages,
    byId,
    hnIds: items.map((item) => item.id),
    topPrefix,
    winnerId,
  };
}

const DATASETS = new Map<SectionFeed, SectionDataset>(
  SECTION_CONFIGS.map((config) => [config.feed, buildSection(config)]),
);

const activeScreen = (page: Page) => page.locator('.screen-motion[data-active="true"]');
const activePane = (page: Page, feed?: string) =>
  activeScreen(page).locator(`.home-feed-pane[data-pane="current"]${feed ? `[data-feed="${feed}"]` : ""}`);
const homeTabs = (page: Page) => activeScreen(page).locator(".home-feed-tabs").last();
const sortGroup = (page: Page, section: SectionDataset) =>
  activeScreen(page).getByRole("group", { name: section.groupName, exact: true });

async function seedOptionalTabs(page: Page) {
  await page.addInitScript((tabs) => {
    try {
      if (!localStorage.getItem("hacx-home-tabs")) {
        localStorage.setItem("hacx-home-tabs", JSON.stringify(tabs));
      }
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  }, ALL_HOME_TABS);
}

async function openUrl(page: Page, url: string) {
  const account = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/account");
  await page.goto(url);
  await account;
}

async function reloadPage(page: Page) {
  const account = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/account");
  await page.reload();
  await account;
}

async function storyIds(pane: Locator): Promise<number[]> {
  return pane.locator("article.story[data-item-id]").evaluateAll((nodes) =>
    nodes.map((node) => Number((node as HTMLElement).dataset.itemId)).filter(Number.isFinite),
  );
}

async function expectSortControls(group: Locator, pressed: "HN order" | "Top") {
  await expect(group).toBeVisible();
  const buttons = group.locator("button");
  await expect(buttons).toHaveCount(2);
  await expect(buttons).toHaveText(["HN order", "Top"]);
  await expect(group.getByRole("button", { name: "HN order", exact: true })).toHaveAttribute(
    "aria-pressed",
    pressed === "HN order" ? "true" : "false",
  );
  await expect(group.getByRole("button", { name: "Top", exact: true })).toHaveAttribute(
    "aria-pressed",
    pressed === "Top" ? "true" : "false",
  );
}

async function expectHnOrder(pane: Locator, section: SectionDataset) {
  await expect(pane.locator(`article.story[data-item-id="${section.hnIds[0]}"]`)).toBeVisible({ timeout: 15000 });
  await expect.poll(async () => {
    const ids = await storyIds(pane);
    return ids.length >= PAGE_SIZE && ids.every((id, index) => id === section.hnIds[index]);
  }).toBe(true);
}

async function expectTopOrder(pane: Locator, section: SectionDataset) {
  await expect(pane.locator(`article.story[data-item-id="${section.winnerId}"]`)).toBeVisible({ timeout: 15000 });
  await expect.poll(() => storyIds(pane).then((ids) => ids.slice(0, section.topPrefix.length))).toEqual(section.topPrefix);
  const ids = await storyIds(pane);
  expect(ids.length).toBeGreaterThanOrEqual(PAGE_SIZE);
  for (let i = 1; i < ids.length; i++) {
    const prev = section.byId.get(ids[i - 1]);
    const curr = section.byId.get(ids[i]);
    expect(prev, `unknown item id ${ids[i - 1]}`).toBeDefined();
    expect(curr, `unknown item id ${ids[i]}`).toBeDefined();
    expect(compareTop(prev!, curr!), `${prev!.id} should precede ${curr!.id}`).toBeLessThanOrEqual(0);
  }
}

async function switchHomeTab(page: Page, name: string) {
  const tab = homeTabs(page).getByRole("tab", { name, exact: true });
  await tab.scrollIntoViewIfNeeded();
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

async function expectTouchTarget(locator: Locator, maxRight: number, min = 44) {
  const box = await locator.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.width).toBeGreaterThanOrEqual(min);
  expect(box!.height).toBeGreaterThanOrEqual(min);
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(maxRight + 0.5);
}

test.beforeEach(async ({ page }) => {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (BLOCKED_HN_HOSTS.has(url.hostname)) {
      await route.abort("blockedbyclient");
      return;
    }
    if (url.pathname === "/api/hn" && url.searchParams.has("feed")) {
      const feed = url.searchParams.get("feed") as SectionFeed;
      const dataset = DATASETS.get(feed);
      if (dataset && route.request().method() === "GET") {
        const pageIndex = Math.max(0, Number(url.searchParams.get("page") ?? "0") || 0);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "cache-control": "no-store" },
          body: JSON.stringify({
            items: dataset.pages[pageIndex] ?? [],
            more: pageIndex < dataset.pages.length - 1,
          }),
        });
        return;
      }
    }
    await route.continue();
  });
});

for (const config of SECTION_CONFIGS) {
  test(`${config.tabLabel} deep link defaults to HN order, sorts Top across page 2, and restores HN order`, async ({ page }) => {
    const section = DATASETS.get(config.feed)!;
    const writes: string[] = [];
    page.on("request", (req) => {
      if (new URL(req.url()).pathname === "/api/hn" && req.method() !== "GET") {
        writes.push(`${req.method()} ${req.url()}`);
      }
    });

    await openUrl(page, `/feed?feed=${section.feed}`);
    const pane = activePane(page, section.feed);
    const group = sortGroup(page, section);

    await expectSortControls(group, "HN order");
    await expectHnOrder(pane, section);

    await group.getByRole("button", { name: "Top", exact: true }).click();
    await expectSortControls(group, "Top");
    await expectTopOrder(pane, section);

    await group.getByRole("button", { name: "HN order", exact: true }).click();
    await expectSortControls(group, "HN order");
    await expectHnOrder(pane, section);

    expect(writes).toEqual([]);
  });
}

test("Sort state stays independent across Show, Ask, and Jobs through tab switches and reload, and absent on other tabs", async ({ page }) => {
  await seedOptionalTabs(page);
  const show = DATASETS.get("show")!;
  const ask = DATASETS.get("ask")!;
  const job = DATASETS.get("job")!;

  await openUrl(page, "/feed");
  await expect(homeTabs(page).getByRole("tab")).toHaveText(["For you", "Latest", "Top", "Ask", "Show", "Jobs"]);

  for (const unrelated of ["For you", "New", "Top"]) {
    await switchHomeTab(page, unrelated);
    await expect(activeScreen(page).getByRole("group", { name: /^Sort (Show|Ask|Jobs)$/ })).toHaveCount(0);
  }

  await switchHomeTab(page, "Show");
  await expectSortControls(sortGroup(page, show), "HN order");
  await expectHnOrder(activePane(page, "show"), show);
  await sortGroup(page, show).getByRole("button", { name: "Top", exact: true }).click();
  await expectTopOrder(activePane(page, "show"), show);

  await switchHomeTab(page, "Ask");
  await expectSortControls(sortGroup(page, ask), "HN order");
  await expectHnOrder(activePane(page, "ask"), ask);

  await switchHomeTab(page, "Jobs");
  await expectSortControls(sortGroup(page, job), "HN order");
  await expectHnOrder(activePane(page, "job"), job);
  await sortGroup(page, job).getByRole("button", { name: "Top", exact: true }).click();
  await expectTopOrder(activePane(page, "job"), job);

  await switchHomeTab(page, "Show");
  await expectSortControls(sortGroup(page, show), "Top");
  await expectTopOrder(activePane(page, "show"), show);

  await switchHomeTab(page, "Ask");
  await expectSortControls(sortGroup(page, ask), "HN order");
  await expectHnOrder(activePane(page, "ask"), ask);

  await switchHomeTab(page, "For you");
  await expect(activeScreen(page).getByRole("group", { name: /^Sort (Show|Ask|Jobs)$/ })).toHaveCount(0);

  await reloadPage(page);

  await switchHomeTab(page, "Show");
  await expectSortControls(sortGroup(page, show), "Top");
  await expectTopOrder(activePane(page, "show"), show);

  await switchHomeTab(page, "Ask");
  await expectSortControls(sortGroup(page, ask), "HN order");
  await expectHnOrder(activePane(page, "ask"), ask);

  await switchHomeTab(page, "Jobs");
  await expectSortControls(sortGroup(page, job), "Top");
  await expectTopOrder(activePane(page, "job"), job);

  await switchHomeTab(page, "New");
  await expect(activeScreen(page).getByRole("group", { name: /^Sort (Show|Ask|Jobs)$/ })).toHaveCount(0);
});

test("Mobile viewport, 44px touch targets, reduced motion, and keyboard toggle work cleanly", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await seedOptionalTabs(page);

  const show = DATASETS.get("show")!;
  const ask = DATASETS.get("ask")!;
  const job = DATASETS.get("job")!;

  await openUrl(page, "/feed?feed=show");
  const showGroup = sortGroup(page, show);
  const showPane = activePane(page, "show");
  await expectSortControls(showGroup, "HN order");
  await expectHnOrder(showPane, show);

  const hnButton = showGroup.getByRole("button", { name: "HN order", exact: true });
  const topButton = showGroup.getByRole("button", { name: "Top", exact: true });
  await expectTouchTarget(hnButton, 390);
  await expectTouchTarget(topButton, 390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await hnButton.focus();
  await expect(hnButton).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(topButton).toBeFocused();
  await page.keyboard.press("Enter");
  await expectSortControls(showGroup, "Top");
  await expectTopOrder(showPane, show);

  await page.keyboard.press("Shift+Tab");
  await expect(hnButton).toBeFocused();
  await page.keyboard.press("Space");
  await expectSortControls(showGroup, "HN order");
  await expectHnOrder(showPane, show);

  for (const section of [ask, job]) {
    await switchHomeTab(page, section.tabLabel);
    const group = sortGroup(page, section);
    await expectSortControls(group, "HN order");
    await expectTouchTarget(group.getByRole("button", { name: "HN order", exact: true }), 390);
    await expectTouchTarget(group.getByRole("button", { name: "Top", exact: true }), 390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

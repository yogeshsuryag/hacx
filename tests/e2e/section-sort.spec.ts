import { test, expect, type Locator, type Page, type Route } from "@playwright/test";

const BLOCKED_HN_HOSTS = new Set(["news.ycombinator.com", "hacker-news.firebaseio.com", "hn.algolia.com"]);
const ALL_HOME_TABS = ["foryou", "new", "top", "ask", "show", "job"];
const PAGE_SIZE = 24;

type SectionFeed = "show" | "ask" | "job";
type MockItem = {
  id: number; type: "story" | "job"; by: string; title: string;
  text?: string; url?: string; score: number; descendants: number; time: number; kids: number[];
};
type Section = {
  feed: SectionFeed; tab: "Show" | "Ask" | "Jobs"; group: "Sort Show" | "Sort Ask" | "Sort Jobs";
  pages: MockItem[][]; byId: Map<number, MockItem>; hnIds: number[]; topPrefix: number[]; winnerId: number;
};

const compareTop = (a: MockItem, b: MockItem) => (b.score - a.score) || (b.time - a.time) || (b.id - a.id);

function buildSection(feed: SectionFeed, tab: Section["tab"], group: Section["group"], baseId: number, baseTime: number, prefix: string): Section {
  const isJob = feed === "job";
  const item = (id: number, title: string, score: number, time: number): MockItem => ({
    id, type: isJob ? "job" : "story", by: "fixture", title: `${prefix}: ${title}`, score,
    descendants: isJob ? 0 : 2, time, kids: [],
    ...(feed === "ask" ? { text: "<p>Fixture section item.</p>" } : { url: `https://example.test/${feed}/${id}` }),
  });
  const items = Array.from({ length: 28 }, (_, i) => item(baseId + 100 + i, `Item ${i + 1}`, 40 - i, baseTime - 1000 - i));
  const [tieNew, tieOld, sameLow, sameHigh, page0High, winnerId] = [
    baseId + 210, baseId + 290, baseId + 310, baseId + 320, baseId + 400, baseId + 999,
  ];
  // Tie-breaks sit out of order on page 0; winner sits on page 1 with an older timestamp.
  items[2] = item(tieNew, "Tie score newer time", 150, baseTime + 100);
  items[7] = item(tieOld, "Tie score older time", 150, baseTime + 50);
  items[11] = item(sameLow, "Tie time lower id", 120, baseTime + 20);
  items[16] = item(sameHigh, "Tie time higher id", 120, baseTime + 20);
  items[19] = item(page0High, "Page 1 high score", 200, baseTime);
  items[25] = item(winnerId, "Page 2 winner", 999, baseTime - 50);
  return {
    feed, tab, group, pages: [items.slice(0, PAGE_SIZE), items.slice(PAGE_SIZE)],
    byId: new Map(items.map((x) => [x.id, x])), hnIds: items.map((x) => x.id),
    topPrefix: [winnerId, page0High, tieNew, tieOld, sameHigh, sameLow], winnerId,
  };
}

const SECTIONS: Section[] = [
  buildSection("show", "Show", "Sort Show", 71000, 1712000000, "Show HN"),
  buildSection("ask", "Ask", "Sort Ask", 72000, 1712100000, "Ask HN"),
  buildSection("job", "Jobs", "Sort Jobs", 73000, 1712200000, "Jobs"),
];
const DATASETS = new Map(SECTIONS.map((s) => [s.feed, s]));
const activeScreen = (page: Page) => page.locator('.screen-motion[data-active="true"]');
const activePane = (page: Page, feed: SectionFeed) => activeScreen(page).locator(`.home-feed-pane[data-pane="current"][data-feed="${feed}"]`);
const homeTabs = (page: Page) => activeScreen(page).locator(".home-feed-tabs").last();
const sortGroup = (page: Page, s: Section) => activeScreen(page).getByRole("group", { name: s.group, exact: true });
const isFeedReq = (url: URL, feed: string, pageNum?: string) =>
  url.pathname === "/api/hn" && url.searchParams.get("feed") === feed && (pageNum === undefined || url.searchParams.get("page") === pageNum);
const fulfillPage = (route: Route, s: Section, pageIndex: number) => route.fulfill({
  status: 200, contentType: "application/json", headers: { "cache-control": "no-store" },
  body: JSON.stringify({ items: s.pages[pageIndex] ?? [], more: pageIndex < s.pages.length - 1 }),
});
const storyIds = (pane: Locator) => pane.locator("article.story[data-item-id]")
  .evaluateAll((nodes) => nodes.map((n) => Number((n as HTMLElement).dataset.itemId)).filter(Number.isFinite));

async function seedOptionalTabs(page: Page) {
  await page.addInitScript((tabs) => {
    try { if (!localStorage.getItem("hacx-home-tabs")) localStorage.setItem("hacx-home-tabs", JSON.stringify(tabs)); }
    catch { /* Restricted storage context. */ }
  }, ALL_HOME_TABS);
}

async function openWithAccount(page: Page, url?: string) {
  const account = page.waitForResponse((res) => new URL(res.url()).pathname === "/api/account");
  await (url ? page.goto(url) : page.reload());
  await account;
}

async function expectTopOrder(pane: Locator, s: Section) {
  await expect(pane.locator(`article.story[data-item-id="${s.winnerId}"]`)).toBeVisible({ timeout: 15000 });
  await expect.poll(() => storyIds(pane).then((ids) => ids.slice(0, s.topPrefix.length))).toEqual(s.topPrefix);
  const ids = await storyIds(pane);
  expect(ids.length).toBeGreaterThanOrEqual(PAGE_SIZE);
  for (let i = 1; i < ids.length; i++) expect(compareTop(s.byId.get(ids[i - 1])!, s.byId.get(ids[i])!)).toBeLessThanOrEqual(0);
}

async function switchTab(page: Page, name: string) {
  const tab = homeTabs(page).getByRole("tab", { name, exact: true });
  await tab.scrollIntoViewIfNeeded();
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

test.beforeEach(async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (BLOCKED_HN_HOSTS.has(url.hostname)) return route.abort("blockedbyclient");
    const dataset = url.pathname === "/api/hn" && route.request().method() === "GET"
      ? DATASETS.get(url.searchParams.get("feed") as SectionFeed) : undefined;
    if (dataset) return fulfillPage(route, dataset, Math.max(0, Number(url.searchParams.get("page") ?? "0") || 0));
    return route.continue();
  });
});

for (const section of SECTIONS) {
  test(`${section.tab} deep link defaults to Top order with no sort control and ignores stale HN-order storage`, async ({ page }) => {
    const writes: string[] = [];
    page.on("request", (req) => {
      if (new URL(req.url()).pathname === "/api/hn" && req.method() !== "GET") writes.push(`${req.method()} ${req.url()}`);
    });
    await page.addInitScript((feed) => {
      try { localStorage.setItem(`hacx-feed-sort-${feed}`, "default"); } catch {}
    }, section.feed);
    await openWithAccount(page, `/feed?feed=${section.feed}`);
    const pane = activePane(page, section.feed);
    await expect(sortGroup(page, section)).toHaveCount(0);
    await expectTopOrder(pane, section);
    expect(writes).toEqual([]);
  });
}

test("All three fixed Top sections stay ranked after tab switches and reload", async ({ page }) => {
  // This journey verifies three sections twice across a full reload.
  test.setTimeout(90_000);
  await seedOptionalTabs(page);
  const [show, ask, job] = SECTIONS;
  const noSort = () => expect(activeScreen(page).getByRole("group", { name: /^Sort (Show|Ask|Jobs)$/ })).toHaveCount(0);
  await openWithAccount(page, "/feed");
  await expect(homeTabs(page).getByRole("tab")).toHaveText(["For you", "Latest", "Top", "Ask", "Show", "Jobs"]);
  for (const name of ["For you", "New", "Top"]) { await switchTab(page, name); await noSort(); }
  for (const s of [show, ask, job]) {
    await switchTab(page, s.tab);
    await noSort();
    await expectTopOrder(activePane(page, s.feed), s);
  }
  await switchTab(page, "For you");
  await openWithAccount(page);
  for (const s of [show, ask, job]) {
    await switchTab(page, s.tab);
    await noSort();
    await expectTopOrder(activePane(page, s.feed), s);
  }
  await switchTab(page, "New");
  await noSort();
});

test("Jobs fixed Top fits a mobile viewport and ignores stale local HN order", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await seedOptionalTabs(page);
  await page.addInitScript(() => localStorage.setItem("hacx-feed-sort-job", "default"));
  const job = DATASETS.get("job")!;
  await openWithAccount(page, "/feed?feed=job");
  await expect(sortGroup(page, job)).toHaveCount(0);
  await expectTopOrder(activePane(page, "job"), job);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Jobs waits for the whole Top scan, including page 2", async ({ page }) => {
  const job = DATASETS.get("job")!;
  let markStarted!: () => void, releasePage1!: () => void;
  const page1Started = new Promise<void>((r) => { markStarted = r; });
  const page1Gate = new Promise<void>((r) => { releasePage1 = r; });
  await page.route("**/api/hn?*", async (route) => {
    if (!isFeedReq(new URL(route.request().url()), "job", "1")) return route.fallback();
    markStarted();
    await page1Gate;
    return fulfillPage(route, job, 1);
  });
  try {
    await openWithAccount(page, "/feed?feed=job");
    await page1Started;
    const pane = activePane(page, "job");
    await expect(pane.locator("article.story")).toHaveCount(0);
    await expect(sortGroup(page, job)).toHaveCount(0);
    releasePage1();
    await expectTopOrder(pane, job);
  } finally {
    releasePage1();
  }
});

test("Jobs initial Top scan error can be retried without displaying unsorted rows", async ({ page }) => {
  const job = DATASETS.get("job")!;
  let page1Attempts = 0;
  await page.route("**/api/hn?*", (route) => {
    if (!isFeedReq(new URL(route.request().url()), "job", "1")) return route.fallback();
    if (++page1Attempts === 1) {
      return route.fulfill({
        status: 500, contentType: "application/json", headers: { "cache-control": "no-store" },
        body: JSON.stringify({ error: "Upstream unavailable" }),
      });
    }
    return fulfillPage(route, job, 1);
  });
  await openWithAccount(page, "/feed?feed=job");
  const pane = activePane(page, "job");
  await expect(pane.getByText("Couldn’t refresh this feed", { exact: true })).toBeVisible();
  await expect(pane.locator("article.story")).toHaveCount(0);
  await pane.getByRole("button", { name: "Retry feed", exact: true }).click();
  await expect(pane.getByText("Couldn’t refresh this feed", { exact: true })).toHaveCount(0);
  await expectTopOrder(pane, job);
  await expect(sortGroup(page, job)).toHaveCount(0);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Item } from "../lib/hn.ts";
import { memory, type FeedResponse } from "../lib/client.ts";
import { loadHomeFeed } from "../lib/feed-source.ts";
import {
  TOP_FEED_CONCURRENCY,
  TOP_FEED_MAX_ITEMS,
  TOP_FEED_MAX_PAGES,
  TOP_FEED_PAGE_SIZE,
  compareTopItems,
  createTopFeedLoader,
  isTopSortableSection,
  rankTopItems,
  resetTopFeedCache,
  type TopFeedReader,
} from "../lib/top-feed.ts";

const makeItem = (id: number, overrides: Partial<Item> = {}): Item => ({
  id,
  type: "story",
  time: 1_700_000_000 + id,
  title: `Item ${id}`,
  ...overrides,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function pageFromUrl(url: string): { feed: string; page: number } {
  const params = new URL(url, "https://hacx.local").searchParams;
  return {
    feed: params.get("feed") || "",
    page: Number(params.get("page") || 0),
  };
}

function paginatedReader(pages: Record<string, Item[][]>) {
  const calls: { url: string; fresh: boolean }[] = [];
  const read: TopFeedReader = async <T,>(url: string, fresh = false) => {
    calls.push({ url, fresh });
    const { feed, page } = pageFromUrl(url);
    const list = pages[feed] || [];
    const items = list[page] || [];
    const more = page + 1 < list.length;
    return { items, more } as T;
  };
  return { read, calls };
}

test("isTopSortableSection matches only show, ask, and job", () => {
  assert.equal(isTopSortableSection("show"), true);
  assert.equal(isTopSortableSection("ask"), true);
  assert.equal(isTopSortableSection("job"), true);
  assert.equal(isTopSortableSection("top"), false);
  assert.equal(isTopSortableSection("new"), false);
  assert.equal(isTopSortableSection("best"), false);
  assert.equal(isTopSortableSection("foryou"), false);
  assert.equal(isTopSortableSection("following"), false);
});

test("compareTopItems and rankTopItems sort by score, time, id desc without inventing votes", () => {
  const items: Item[] = [
    makeItem(1, { score: 10, time: 100 }),
    makeItem(2, { score: 50, time: 100 }),
    makeItem(3, { score: 50, time: 200 }),
    makeItem(4, { score: 50, time: 200 }),
    makeItem(5, { score: 0, time: 500 }),
    makeItem(6, { score: undefined, time: 999 }),
    makeItem(7, { score: undefined, time: 999 }),
    makeItem(8, { score: 900, dead: true }),
    makeItem(9, { score: 800, deleted: true }),
    makeItem(3, { score: 50, time: 200 }), // duplicate id
  ];

  assert.ok(compareTopItems(items[3], items[2]) < 0);
  const ranked = rankTopItems(items);
  assert.deepEqual(
    ranked.map((item) => item.id),
    [4, 3, 2, 1, 5, 7, 6],
  );
  // Real 0 ranks ahead of missing score, and missing scores stay undefined.
  assert.equal(ranked[4].score, 0);
  assert.equal(ranked[5].score, undefined);
  assert.equal(ranked[6].score, undefined);
  assert.equal("score" in ranked[5] ? ranked[5].score : undefined, undefined);
});

test("single-page section stops at page 0 when more is false", async () => {
  const loader = createTopFeedLoader();
  const { read, calls } = paginatedReader({
    job: [[makeItem(1, { score: 1 }), makeItem(2, { score: 5 }), makeItem(3, { score: 3 })]],
  });

  const page0 = await loader.loadPage("job", 0, { read });
  assert.deepEqual(page0.items.map((i) => i.id), [2, 3, 1]);
  assert.equal(page0.more, false);
  assert.equal(page0.total, 3);
  assert.equal(page0.pages, 1);
  assert.deepEqual(calls, [{ url: "/api/hn?feed=job&page=0", fresh: false }]);
});

test("multi-page scan ranks globally, paginates 24 per page, and caps at 200 items / 9 pages", async () => {
  const loader = createTopFeedLoader();
  const all = Array.from({ length: 50 }, (_, idx) =>
    makeItem(idx + 1, { score: idx + 1, time: 1_700_000_000 }),
  );
  const pages = [all.slice(0, 24), all.slice(24, 48), all.slice(48, 50)];
  const { read, calls } = paginatedReader({ show: pages });

  const page0 = await loader.loadPage("show", 0, { read });
  assert.equal(calls.length, 3);
  assert.equal(page0.items.length, TOP_FEED_PAGE_SIZE);
  assert.equal(page0.items[0].id, 50);
  assert.equal(page0.items[23].id, 27);
  assert.equal(page0.more, true);
  assert.equal(page0.total, 50);
  assert.equal(page0.pages, 3);

  // Later pages reuse snapshot even with fresh=true.
  const page1 = await loader.loadPage("show", 1, { read, fresh: true });
  const page2 = await loader.loadPage("show", 2, { read, fresh: true });
  assert.equal(calls.length, 3);
  assert.equal(page1.items.length, 24);
  assert.equal(page1.items[0].id, 26);
  assert.equal(page1.more, true);
  assert.deepEqual(page2.items.map((i) => i.id), [2, 1]);
  assert.equal(page2.more, false);

  // Endless more=true stops at TOP_FEED_MAX_PAGES and TOP_FEED_MAX_ITEMS.
  const capLoader = createTopFeedLoader();
  const capCalls: number[] = [];
  const capRead: TopFeedReader = async <T,>(url: string) => {
    const { page } = pageFromUrl(url);
    capCalls.push(page);
    const items = Array.from({ length: TOP_FEED_PAGE_SIZE }, (_, i) => {
      const id = page * TOP_FEED_PAGE_SIZE + i + 1;
      return makeItem(id, { score: id });
    });
    return { items, more: true } as T;
  };
  const capped = await capLoader.loadPage("ask", 0, { read: capRead });
  assert.equal(capCalls.length, TOP_FEED_MAX_PAGES);
  assert.equal(capped.total, TOP_FEED_MAX_ITEMS);
  assert.equal(capped.items[0].id, TOP_FEED_MAX_ITEMS);
});

test("parallel scan respects concurrency cap and handles earlier parallel responses safely", async () => {
  const loader = createTopFeedLoader();
  const p1 = deferred<FeedResponse>();
  const p2 = deferred<FeedResponse>();
  let inFlight = 0;
  let maxInFlight = 0;
  const requested: number[] = [];

  const read: TopFeedReader = async <T,>(url: string) => {
    const { page } = pageFromUrl(url);
    requested.push(page);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      if (page === 0) return { items: [makeItem(1, { score: 10 })], more: true } as T;
      if (page === 1) return (await p1.promise) as T;
      if (page === 2) return (await p2.promise) as T;
      throw new Error(`Unexpected page ${page}`);
    } finally {
      inFlight--;
    }
  };

  const resultPromise = loader.loadPage("show", 0, { read });
  await Promise.resolve();
  // Speculative page 2 rejects BEFORE page 1 resolves with more=false.
  p2.reject(new Error("out of range"));
  await Promise.resolve();
  p1.resolve({ items: [makeItem(2, { score: 20 })], more: false });

  const result = await resultPromise;
  assert.ok(maxInFlight <= TOP_FEED_CONCURRENCY);
  assert.deepEqual(requested, [0, 1, 2]);
  assert.deepEqual(result.items.map((i) => i.id), [2, 1]);
  assert.equal(result.more, false);
});

test("in-flight requests dedup per section and fresh page 0 waits then revalidates", async () => {
  const loader = createTopFeedLoader();
  const firstGate = deferred<FeedResponse>();
  const freshGate = deferred<FeedResponse>();
  const calls: { url: string; fresh: boolean }[] = [];

  const read: TopFeedReader = async <T,>(url: string, fresh = false) => {
    calls.push({ url, fresh });
    if (fresh) return (await freshGate.promise) as T;
    return (await firstGate.promise) as T;
  };

  const p0 = loader.loadPage("show", 0, { read, fresh: false });
  const p1 = loader.loadPage("show", 1, { read, fresh: true });
  const pFreshA = loader.loadPage("show", 0, { read, fresh: true });
  const pFreshB = loader.loadPage("show", 0, { read, fresh: true });

  // Only the initial non-fresh scan is active so far.
  assert.equal(calls.length, 1);
  assert.equal(calls[0].fresh, false);

  const initialItems = Array.from({ length: 26 }, (_, i) => makeItem(i + 1, { score: i + 1 }));
  firstGate.resolve({ items: initialItems, more: false });

  const [r0, r1] = await Promise.all([p0, p1]);
  assert.equal(r0.items[0].id, 26);
  assert.deepEqual(r1.items.map((i) => i.id), [2, 1]);

  // Both concurrent fresh page 0 callers dedup onto a single revalidation scan.
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(calls.length, 2);
  assert.equal(calls[1].fresh, true);

  freshGate.resolve({
    items: [makeItem(99, { score: 999 }), ...initialItems.slice(0, 10)],
    more: false,
  });
  const [rfA, rfB] = await Promise.all([pFreshA, pFreshB]);
  assert.equal(rfA.items[0].id, 99);
  assert.equal(rfB.items[0].id, 99);
  assert.equal(calls.length, 2);
});

test("network failures and malformed responses never publish partial snapshots", async () => {
  const loader = createTopFeedLoader();
  let failPage1 = true;
  let calls = 0;

  const read: TopFeedReader = async <T,>(url: string) => {
    calls++;
    const { page } = pageFromUrl(url);
    if (page === 0) return { items: [makeItem(1, { score: 10 })], more: true } as T;
    if (page === 1 && failPage1) throw new Error("network down");
    return { items: [makeItem(2, { score: 50 })], more: false } as T;
  };

  await assert.rejects(() => loader.loadPage("ask", 0, { read }), /network down/);
  assert.equal(calls, 3);

  // Cache remained empty, so retry succeeds cleanly.
  failPage1 = false;
  const loaded = await loader.loadPage("ask", 0, { read });
  assert.deepEqual(loaded.items.map((i) => i.id), [2, 1]);

  // Failed fresh revalidation preserves the previous valid snapshot.
  const failingRefresh: TopFeedReader = async <T,>(url: string) => {
    const { page } = pageFromUrl(url);
    if (page === 0) return { items: [makeItem(99, { score: 99 })], more: true } as T;
    return { bad: true } as unknown as T;
  };
  await assert.rejects(() => loader.loadPage("ask", 0, { read: failingRefresh, fresh: true }));
  const preserved = await loader.loadPage("ask", 0, { read: failingRefresh, fresh: false });
  assert.deepEqual(preserved.items.map((i) => i.id), [2, 1]);
});

test("sections maintain independent snapshots", async () => {
  const loader = createTopFeedLoader();
  const { read, calls } = paginatedReader({
    show: [[makeItem(1, { score: 10 })]],
    ask: [[makeItem(2, { score: 20 })]],
  });

  const show = await loader.loadPage("show", 0, { read });
  const ask = await loader.loadPage("ask", 0, { read });
  assert.deepEqual(show.items.map((i) => i.id), [1]);
  assert.deepEqual(ask.items.map((i) => i.id), [2]);
  assert.equal(calls.length, 2);
});

test("loadHomeFeed sorts only show/ask/job when order is top and leaves other feeds untouched", async () => {
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    requested.push(url);
    if (url.includes("feed=show&page=0")) {
      return Response.json({ items: [makeItem(1, { score: 5 })], more: true });
    }
    if (url.includes("feed=show&page=1")) {
      return Response.json({ items: [makeItem(2, { score: 50 })], more: false });
    }
    if (url.includes("feed=top&page=0")) {
      return Response.json({ items: [makeItem(10, { score: 1 }), makeItem(11, { score: 99 })], more: true });
    }
    return Response.json({ items: [], more: false });
  };
  resetTopFeedCache();
  memory.clear();
  try {
    const topShow = await loadHomeFeed("show", 0, [], [], false, "top");
    assert.deepEqual(topShow.items.map((i) => i.id), [2, 1]);
    assert.deepEqual(requested, [
      "/api/hn?feed=show&page=0",
      "/api/hn?feed=show&page=1",
      "/api/hn?feed=show&page=2",
    ]);

    requested.length = 0;
    const defaultTop = await loadHomeFeed("top", 0, [], [], false, "top");
    assert.deepEqual(defaultTop.items.map((i) => i.id), [10, 11]);
    assert.deepEqual(requested, ["/api/hn?feed=top&page=0"]);

    requested.length = 0;
    memory.clear();
    const defaultShow = await loadHomeFeed("show", 0, [], [], false, "default");
    assert.deepEqual(defaultShow.items.map((i) => i.id), [1]);
    assert.deepEqual(requested, ["/api/hn?feed=show&page=0"]);
  } finally {
    globalThis.fetch = originalFetch;
    memory.clear();
    resetTopFeedCache();
  }
});

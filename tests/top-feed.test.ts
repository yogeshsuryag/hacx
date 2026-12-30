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
  createTopFeedLoader,
  canToggleSectionSort,
  isFixedTopSection,
  isTopSortableSection,
  rankTopItems,
  resetTopFeedCache,
  type TopFeedReader,
} from "../lib/top-feed.ts";

const item = (id: number, overrides: Partial<Item> = {}): Item => ({
  id,
  type: "story",
  time: 1_700_000_000 + id,
  title: `Item ${id}`,
  ...overrides,
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const pageOf = (url: string) => {
  const params = new URL(url, "https://hacx.local").searchParams;
  return { feed: params.get("feed") || "", page: Number(params.get("page") || 0) };
};

function paginatedReader(pages: Record<string, Item[][]>, includePages = false) {
  const calls: { url: string; fresh: boolean }[] = [];
  const read: TopFeedReader = async <T,>(url: string, fresh = false) => {
    calls.push({ url, fresh });
    const { feed, page } = pageOf(url);
    const list = pages[feed] || [];
    const res: FeedResponse = { items: list[page] || [], more: page + 1 < list.length };
    if (includePages) res.pages = list.length;
    return res as T;
  };
  return { read, calls };
}

test("isTopSortableSection and rankTopItems preserve score/time/id order and dedupe", () => {
  assert.deepEqual(
    ["show", "ask", "job", "top", "new", "best", "foryou", "following"].map(isTopSortableSection),
    [true, true, true, false, false, false, false, false],
  );
  const ranked = rankTopItems([
    item(1, { score: 10, time: 100 }),
    item(2, { score: 50, time: 100 }),
    item(3, { score: 50, time: 200 }),
    item(4, { score: 50, time: 200 }),
    item(5, { score: 0, time: 500 }),
    item(6, { score: undefined, time: 999 }),
    item(7, { score: undefined, time: 999 }),
    item(8, { score: 900, dead: true }),
    item(9, { score: 800, deleted: true }),
    item(3, { score: 50, time: 200 }),
  ]);
  assert.deepEqual(ranked.map((i) => i.id), [4, 3, 2, 1, 5, 7, 6]);
  assert.equal(ranked[4].score, 0);
  assert.equal(ranked[5].score, undefined);
});

test("known page count stops short scans without a speculative page; missing pages falls back", async () => {
  const twoPages = [
    Array.from({ length: 24 }, (_, i) => item(i + 1, { score: i + 1 })),
    [item(25, { score: 99 }), item(26, { score: 50 })],
  ];
  const withCount = paginatedReader({ show: twoPages }, true);
  const res = await createTopFeedLoader().loadPage("show", 0, { read: withCount.read });
  assert.equal(withCount.calls.length, 2);
  assert.equal(res.items[0].id, 25);
  assert.equal(res.pages, 2);
  assert.equal(res.more, true);

  // Older responses without `pages` still stop after scanning the short section.
  const withoutCount = paginatedReader({ show: twoPages }, false);
  const fallback = await createTopFeedLoader().loadPage("show", 0, { read: withoutCount.read });
  assert.equal(withoutCount.calls.length, 3);
  assert.equal(fallback.items[0].id, 25);

  // Single-page section stops at page 0.
  const single = paginatedReader({ job: [[item(1, { score: 1 }), item(2, { score: 5 })]] });
  const page0 = await createTopFeedLoader().loadPage("job", 0, { read: single.read });
  assert.deepEqual(page0.items.map((i) => i.id), [2, 1]);
  assert.equal(single.calls.length, 1);
  assert.equal(page0.more, false);
});

test("multi-page scan paginates stably at 24/page and caps at 200 items / 9 pages", async () => {
  const all = Array.from({ length: 50 }, (_, i) => item(i + 1, { score: i + 1, time: 1_700_000_000 }));
  const { read, calls } = paginatedReader({ show: [all.slice(0, 24), all.slice(24, 48), all.slice(48)] }, true);
  const loader = createTopFeedLoader();

  const p0 = await loader.loadPage("show", 0, { read });
  const p1 = await loader.loadPage("show", 1, { read, fresh: true });
  const p2 = await loader.loadPage("show", 2, { read, fresh: true });
  assert.equal(calls.length, 3);
  assert.equal(p0.items.length, TOP_FEED_PAGE_SIZE);
  assert.equal(p0.items[0].id, 50);
  assert.equal(p1.items[0].id, 26);
  assert.deepEqual(p2.items.map((i) => i.id), [2, 1]);
  assert.equal(p2.more, false);

  const capCalls: number[] = [];
  const capRead: TopFeedReader = async <T,>(url: string) => {
    const { page } = pageOf(url);
    capCalls.push(page);
    return {
      items: Array.from({ length: TOP_FEED_PAGE_SIZE }, (_, i) => item(page * TOP_FEED_PAGE_SIZE + i + 1, { score: page * TOP_FEED_PAGE_SIZE + i + 1 })),
      more: true,
    } as T;
  };
  const capped = await createTopFeedLoader().loadPage("ask", 0, { read: capRead });
  assert.equal(capCalls.length, TOP_FEED_MAX_PAGES);
  assert.equal(capped.total, TOP_FEED_MAX_ITEMS);
  assert.equal(capped.items[0].id, TOP_FEED_MAX_ITEMS);
});

test("concurrency stays bounded to 2 and ignores a speculative failure past more:false", async () => {
  const p1 = deferred<FeedResponse>();
  const p2 = deferred<FeedResponse>();
  let inFlight = 0;
  let maxInFlight = 0;

  const read: TopFeedReader = async <T,>(url: string) => {
    const { page } = pageOf(url);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      if (page === 0) return { items: [item(1, { score: 10 })], more: true } as T;
      if (page === 1) return (await p1.promise) as T;
      return (await p2.promise) as T;
    } finally {
      inFlight--;
    }
  };

  const pending = createTopFeedLoader().loadPage("show", 0, { read });
  await Promise.resolve();
  p2.reject(new Error("out of range"));
  await Promise.resolve();
  p1.resolve({ items: [item(2, { score: 20 })], more: false });

  const res = await pending;
  assert.ok(maxInFlight <= TOP_FEED_CONCURRENCY);
  assert.deepEqual(res.items.map((i) => i.id), [2, 1]);
  assert.equal(res.more, false);
});

test("in-flight dedup, fresh page 0 revalidation, and TTL apply only to page 0", async () => {
  let clock = 1_000;
  const loader = createTopFeedLoader({ ttlMs: 60_000, now: () => clock });
  const initialGate = deferred<FeedResponse>();
  const freshGate = deferred<FeedResponse>();
  const calls: { fresh: boolean }[] = [];

  const read: TopFeedReader = async <T,>(_url: string, fresh = false) => {
    calls.push({ fresh });
    if (fresh) return (await freshGate.promise) as T;
    if (calls.length === 1) return (await initialGate.promise) as T;
    return { items: [item(200, { score: 500 })], more: false } as T;
  };

  const p0 = loader.loadPage("show", 0, { read });
  const p1 = loader.loadPage("show", 1, { read, fresh: true });
  const fA = loader.loadPage("show", 0, { read, fresh: true });
  const fB = loader.loadPage("show", 0, { read, fresh: true });
  assert.equal(calls.length, 1);

  const seed = Array.from({ length: 26 }, (_, i) => item(i + 1, { score: i + 1 }));
  initialGate.resolve({ items: seed, more: false });
  const [r0, r1] = await Promise.all([p0, p1]);
  assert.equal(r0.items[0].id, 26);
  assert.deepEqual(r1.items.map((i) => i.id), [2, 1]);

  await new Promise<void>((r) => setTimeout(r, 0));
  assert.equal(calls.length, 2);
  assert.equal(calls[1].fresh, true);
  freshGate.resolve({ items: [item(99, { score: 999 }), ...seed.slice(0, 25)], more: false });
  const [rfA, rfB] = await Promise.all([fA, fB]);
  assert.equal(rfA.items[0].id, 99);
  assert.equal(rfB.items[0].id, 99);

  // Within TTL, page 0 reuses snapshot; after TTL, page 1 stays pinned while page 0 refreshes.
  clock += 30_000;
  assert.equal((await loader.loadPage("show", 0, { read })).items[0].id, 99);
  assert.equal(calls.length, 2);

  clock += 40_000;
  const pinnedP1 = await loader.loadPage("show", 1, { read });
  assert.equal(calls.length, 2);
  assert.equal(pinnedP1.items.length, 2);

  const refreshed = await loader.loadPage("show", 0, { read });
  assert.equal(calls.length, 3);
  assert.equal(refreshed.items[0].id, 200);
});

test("failures and malformed responses never publish partial snapshots", async () => {
  const loader = createTopFeedLoader();
  let fail = true;
  const read: TopFeedReader = async <T,>(url: string) => {
    const { page } = pageOf(url);
    if (page === 0) return { items: [item(1, { score: 10 })], more: true, pages: 2 } as T;
    if (fail) throw new Error("network down");
    return { items: [item(2, { score: 50 })], more: false, pages: 2 } as T;
  };

  await assert.rejects(() => loader.loadPage("ask", 0, { read }), /network down/);
  fail = false;
  assert.deepEqual((await loader.loadPage("ask", 0, { read })).items.map((i) => i.id), [2, 1]);

  const badRefresh: TopFeedReader = async <T,>(url: string) =>
    pageOf(url).page === 0
      ? ({ items: [item(99, { score: 99 })], more: true, pages: 2 } as T)
      : ({ bad: true } as unknown as T);
  await assert.rejects(() => loader.loadPage("ask", 0, { read: badRefresh, fresh: true }));
  assert.deepEqual((await loader.loadPage("ask", 0, { read: badRefresh })).items.map((i) => i.id), [2, 1]);
});

test("jobs break equal-score ties by matched title interests without mutating the snapshot or refetching", async () => {
  const loader = createTopFeedLoader();
  const jobs: Item[] = [
    item(1, { type: "job", score: 1, time: 100, title: "Acme hiring Rust Engineer" }),
    item(2, { type: "job", score: 1, time: 300, title: "Beta hiring Chef", url: "https://ycombinator.com/jobs" }),
    item(3, { type: "job", score: 1, time: 200, title: "Gamma hiring Security Engineer" }),
    item(4, { type: "job", score: 5, time: 50, title: "Delta hiring Operations" }),
  ];
  const { read, calls } = paginatedReader({ job: [jobs] }, true);

  // Higher score always wins; among score=1 jobs, explicit title match beats time/id.
  const sec = await loader.loadPage("job", 0, { read, interests: ["Security"] });
  assert.deepEqual(sec.items.map((i) => i.id), [4, 3, 2, 1]);

  // Changing interests reorders a copy of the same snapshot with zero extra requests.
  const prog = await loader.loadPage("job", 0, { read, interests: ["Programming"] });
  assert.deepEqual(prog.items.map((i) => i.id), [4, 1, 2, 3]);

  // Unmatched title gets no fallback Programming or URL-domain boost.
  const startups = await loader.loadPage("job", 0, { read, interests: ["Startups"] });
  assert.deepEqual(startups.items.map((i) => i.id), [4, 2, 3, 1]);
  assert.equal(calls.length, 1);

  // Non-job feeds ignore interests for equal-score ties.
  const show = paginatedReader({
    show: [[
      item(10, { score: 5, time: 100, title: "Show HN: Security tool" }),
      item(11, { score: 5, time: 200, title: "Show HN: Kitchen timer" }),
    ]],
  }, true);
  const showRes = await loader.loadPage("show", 0, { read: show.read, interests: ["Security"] });
  assert.deepEqual(showRes.items.map((i) => i.id), [11, 10]);
});

test("loadHomeFeed sorts only show/ask/job when order is top and forwards interests", async () => {
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    requested.push(url);
    if (url.includes("feed=job&page=0")) {
      return Response.json({
        items: [
          item(1, { type: "job", score: 1, time: 100, title: "Hiring Rust Engineer" }),
          item(2, { type: "job", score: 1, time: 200, title: "Hiring Security Engineer" }),
        ],
        more: false,
        pages: 1,
      });
    }
    if (url.includes("feed=top&page=0")) {
      return Response.json({ items: [item(10, { score: 1 }), item(11, { score: 99 })], more: true, pages: 2 });
    }
    return Response.json({ items: [], more: false, pages: 0 });
  };
  resetTopFeedCache();
  memory.clear();
  try {
    const progJobs = await loadHomeFeed("job", 0, ["Programming"], [], false, "top");
    assert.deepEqual(progJobs.items.map((i) => i.id), [1, 2]);
    assert.deepEqual(requested, ["/api/hn?feed=job&page=0"]);

    requested.length = 0;
    const secJobs = await loadHomeFeed("job", 0, ["Security"], [], false, "top");
    assert.deepEqual(secJobs.items.map((i) => i.id), [2, 1]);
    assert.deepEqual(requested, []);

    const defaultTop = await loadHomeFeed("top", 0, [], [], false, "top");
    assert.deepEqual(defaultTop.items.map((i) => i.id), [10, 11]);
    assert.deepEqual(requested, ["/api/hn?feed=top&page=0"]);

    requested.length = 0;
    memory.clear();
    const defaultJob = await loadHomeFeed("job", 0, ["Programming"], [], false, "default");
    assert.deepEqual(defaultJob.items.map((i) => i.id), [1, 2]);
    assert.deepEqual(requested, ["/api/hn?feed=job&page=0"]);
  } finally {
    globalThis.fetch = originalFetch;
    memory.clear();
    resetTopFeedCache();
  }
});

test("Show and Ask HN are fixed to Top order while only Jobs exposes a user sort toggle", () => {
  assert.deepEqual(
    ["show", "ask", "job", "top", "new", "best", "foryou", "following"].map(isFixedTopSection),
    [true, true, false, false, false, false, false, false],
  );
  assert.deepEqual(
    ["show", "ask", "job", "top", "new", "best", "foryou", "following"].map(canToggleSectionSort),
    [false, false, true, false, false, false, false, false],
  );
});

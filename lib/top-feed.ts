import type { FeedResponse } from "./client.ts";
import { matchedTopics } from "./foryou/classify.ts";
import type { Item } from "./hn.ts";

export type SectionOrder = "default" | "top";
export type TopSortableSection = "show" | "ask" | "job";
export type TopFeedReader = <T>(path: string, fresh?: boolean) => Promise<T>;
export type TopFeedOptions = { read: TopFeedReader; fresh?: boolean; interests?: readonly string[] };

export const TOP_FEED_PAGE_SIZE = 24;
export const TOP_FEED_MAX_ITEMS = 200;
export const TOP_FEED_MAX_PAGES = Math.ceil(TOP_FEED_MAX_ITEMS / TOP_FEED_PAGE_SIZE);
export const TOP_FEED_CONCURRENCY = 2;
export const TOP_FEED_TTL_MS = 60_000;

const TOP_SECTIONS = new Set<string>(["show", "ask", "job"]);
const FIXED_TOP_SECTIONS = new Set<string>(["show", "ask"]);
const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : -Infinity);
const desc = (a: number, b: number) => (a === b ? 0 : b > a ? 1 : -1);
const clampPage = (p: number) => (Number.isFinite(p) ? Math.max(0, Math.floor(p)) : 0);
const pageCount = (r: FeedResponse) =>
  typeof r.pages === "number" && Number.isInteger(r.pages) && r.pages >= 0 ? r.pages : undefined;

export const isTopSortableSection = (feed: string): feed is TopSortableSection => TOP_SECTIONS.has(feed);
export const isFixedTopSection = (feed: string): feed is "show" | "ask" => FIXED_TOP_SECTIONS.has(feed);
export const canToggleSectionSort = (feed: string): feed is TopSortableSection =>
  isTopSortableSection(feed) && !isFixedTopSection(feed);

/** Rank by score desc (missing scores last without inventing votes), newest time desc, then id desc. */
export const compareTopItems = (a: Item, b: Item): number =>
  desc(num(a.score), num(b.score)) || desc(num(a.time), num(b.time)) || desc(a.id, b.id);

/** Filter invalid/dead/deleted items, dedupe by id, and sort without mutating items or inventing scores. */
export function rankTopItems(items: readonly Item[]): Item[] {
  const seen = new Set<number>();
  const out: Item[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object" || !Number.isSafeInteger(item.id) || item.id < 1) continue;
    if (item.dead || item.deleted || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out.sort(compareTopItems);
}

/** For jobs only, break equal-score ties by explicit title-matched interests before time/id. */
function orderJobsForInterests(items: readonly Item[], interests?: readonly string[]): readonly Item[] {
  const wanted = new Set(interests?.filter(Boolean));
  if (!wanted.size) return items;
  const weights = new Map<number, number>();
  for (const item of items) {
    const w = matchedTopics({ type: "job", title: item.title }).reduce(
      (sum, m) => sum + (wanted.has(m.topic) ? m.weight : 0),
      0,
    );
    if (w > 0) weights.set(item.id, w);
  }
  if (!weights.size) return items;
  return items.slice().sort(
    (a, b) =>
      desc(num(a.score), num(b.score)) ||
      desc(weights.get(a.id) ?? 0, weights.get(b.id) ?? 0) ||
      compareTopItems(a, b),
  );
}

function slicePage(items: readonly Item[], page: number, section: TopSortableSection, interests?: readonly string[]): FeedResponse {
  const list = section === "job" ? orderJobsForInterests(items, interests) : items;
  const start = page * TOP_FEED_PAGE_SIZE;
  const end = start + TOP_FEED_PAGE_SIZE;
  return { items: list.slice(start, end), more: list.length > end, total: list.length, pages: Math.ceil(list.length / TOP_FEED_PAGE_SIZE) };
}

function assertFeed(res: unknown): asserts res is FeedResponse {
  if (!res || typeof res !== "object" || !Array.isArray((res as FeedResponse).items)) {
    throw new Error("Couldn’t load Hacker News right now.");
  }
}

async function scanTopSection(section: TopSortableSection, read: TopFeedReader, fresh: boolean): Promise<Item[]> {
  const first = await read<FeedResponse>(`/api/hn?feed=${section}&page=0`, fresh);
  assertFeed(first);
  const firstPages = pageCount(first);
  if (!first.more || (firstPages !== undefined && firstPages <= 1)) {
    return rankTopItems(first.items.slice(0, TOP_FEED_MAX_ITEMS));
  }

  let stopAt = firstPages === undefined ? TOP_FEED_MAX_PAGES : Math.min(TOP_FEED_MAX_PAGES, firstPages);
  const results = new Map<number, FeedResponse>([[0, first]]);
  const failures = new Map<number, unknown>();
  let nextPage = 1;
  let failed = false;

  const worker = async () => {
    while (!failed) {
      const p = nextPage++;
      if (p >= stopAt) break;
      try {
        const res = await read<FeedResponse>(`/api/hn?feed=${section}&page=${p}`, fresh);
        assertFeed(res);
        results.set(p, res);
        const pages = pageCount(res);
        if (pages !== undefined && pages < stopAt) stopAt = pages;
        if (!res.more && p < stopAt) stopAt = p;
      } catch (err) {
        failures.set(p, err);
        failed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(TOP_FEED_CONCURRENCY, stopAt - 1) }, worker));

  const collected: Item[] = [];
  for (let p = 0; p < TOP_FEED_MAX_PAGES; p++) {
    if (failures.has(p)) throw failures.get(p);
    const res = results.get(p);
    if (!res) {
      if (failures.size) throw failures.values().next().value;
      break;
    }
    if (collected.length >= TOP_FEED_MAX_ITEMS) break;
    collected.push(...res.items.slice(0, TOP_FEED_MAX_ITEMS - collected.length));
    const pages = pageCount(res);
    if (!res.more || (pages !== undefined && p + 1 >= pages)) break;
  }
  return rankTopItems(collected);
}

type SectionState = {
  snapshot?: Item[];
  snapshotTime: number;
  snapshotVersion: number;
  inFlight?: { task: Promise<Item[]>; fresh: boolean };
};

export function createTopFeedLoader(config: { ttlMs?: number; now?: () => number } = {}) {
  const ttlMs = config.ttlMs ?? TOP_FEED_TTL_MS;
  const now = config.now ?? Date.now;
  const sections = new Map<TopSortableSection, SectionState>();
  let nextVersion = 0;

  const stateFor = (s: TopSortableSection) =>
    sections.get(s) ?? sections.set(s, { snapshotTime: 0, snapshotVersion: 0 }).get(s)!;

  function startScan(state: SectionState, section: TopSortableSection, read: TopFeedReader, fresh: boolean) {
    const version = ++nextVersion;
    const task = scanTopSection(section, read, fresh)
      .then((ranked) => {
        if (version > state.snapshotVersion) {
          Object.assign(state, { snapshot: ranked, snapshotTime: now(), snapshotVersion: version });
        }
        return ranked;
      })
      .finally(() => {
        if (state.inFlight?.task === task) state.inFlight = undefined;
      });
    state.inFlight = { task, fresh };
    return task;
  }

  async function loadPage(section: TopSortableSection, page: number, options: TopFeedOptions): Promise<FeedResponse> {
    const safePage = clampPage(page);
    const state = stateFor(section);
    const slice = (items: readonly Item[]) => slicePage(items, safePage, section, options.interests);
    if (options.fresh && safePage === 0) {
      while (state.inFlight && !state.inFlight.fresh) await state.inFlight.task.catch(() => {});
      return slice(await (state.inFlight?.task ?? startScan(state, section, options.read, true)));
    }
    if (safePage > 0 && state.snapshot) return slice(state.snapshot);
    if (state.inFlight) return slice(await state.inFlight.task);
    if (state.snapshot && now() - state.snapshotTime < ttlMs) return slice(state.snapshot);
    return slice(await startScan(state, section, options.read, false));
  }

  return {
    loadPage,
    reset(section?: TopSortableSection): void {
      if (section) sections.delete(section);
      else sections.clear();
    },
  };
}

const defaultLoader = createTopFeedLoader();
export const loadTopSectionPage = (section: TopSortableSection, page: number, options: TopFeedOptions) =>
  defaultLoader.loadPage(section, page, options);
export const resetTopFeedCache = (section?: TopSortableSection) => defaultLoader.reset(section);

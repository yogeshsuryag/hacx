import type { FeedResponse } from "./client.ts";
import type { Item } from "./hn.ts";

export type SectionOrder = "default" | "top";
export type TopSortableSection = "show" | "ask" | "job";
export type TopFeedReader = <T>(path: string, fresh?: boolean) => Promise<T>;

export const TOP_FEED_PAGE_SIZE = 24;
export const TOP_FEED_MAX_ITEMS = 200;
export const TOP_FEED_MAX_PAGES = Math.ceil(TOP_FEED_MAX_ITEMS / TOP_FEED_PAGE_SIZE);
export const TOP_FEED_CONCURRENCY = 2;

const TOP_SORTABLE_SECTIONS = new Set<string>(["show", "ask", "job"]);

export function isTopSortableSection(feed: string): feed is TopSortableSection {
  return TOP_SORTABLE_SECTIONS.has(feed);
}

function sortableScore(item: Item): number {
  return typeof item.score === "number" && Number.isFinite(item.score)
    ? item.score
    : Number.NEGATIVE_INFINITY;
}

function sortableTime(item: Item): number {
  return typeof item.time === "number" && Number.isFinite(item.time)
    ? item.time
    : Number.NEGATIVE_INFINITY;
}

/** Rank by score desc (missing scores last without inventing votes), newest time desc, then id desc. */
export function compareTopItems(a: Item, b: Item): number {
  const scoreA = sortableScore(a);
  const scoreB = sortableScore(b);
  if (scoreA !== scoreB) return scoreB > scoreA ? 1 : -1;

  const timeA = sortableTime(a);
  const timeB = sortableTime(b);
  if (timeA !== timeB) return timeB > timeA ? 1 : -1;

  if (a.id !== b.id) return b.id > a.id ? 1 : -1;
  return 0;
}

/** Filter invalid/dead/deleted items, dedupe by id, and sort without mutating items or inventing scores. */
export function rankTopItems(items: readonly Item[]): Item[] {
  const seen = new Set<number>();
  const filtered: Item[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    if (!Number.isSafeInteger(item.id) || item.id < 1) continue;
    if (item.dead || item.deleted) continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    filtered.push(item);
  }
  filtered.sort(compareTopItems);
  return filtered;
}

function slicePage(items: readonly Item[], page: number): FeedResponse {
  const safePage = Number.isFinite(page) ? Math.max(0, Math.floor(page)) : 0;
  const start = safePage * TOP_FEED_PAGE_SIZE;
  const end = start + TOP_FEED_PAGE_SIZE;
  return {
    items: items.slice(start, end),
    more: items.length > end,
    total: items.length,
    pages: Math.ceil(items.length / TOP_FEED_PAGE_SIZE),
  };
}

function assertFeedResponse(response: unknown): asserts response is FeedResponse {
  if (!response || typeof response !== "object" || !Array.isArray((response as FeedResponse).items)) {
    throw new Error("Couldn’t load Hacker News right now.");
  }
}

async function scanTopSection(
  section: TopSortableSection,
  read: TopFeedReader,
  fresh: boolean,
): Promise<Item[]> {
  const first = await read<FeedResponse>(`/api/hn?feed=${section}&page=0`, fresh);
  assertFeedResponse(first);
  if (!first.more) {
    return rankTopItems(first.items.slice(0, TOP_FEED_MAX_ITEMS));
  }

  const results = new Map<number, FeedResponse>([[0, first]]);
  const failures = new Map<number, unknown>();
  let nextPage = 1;
  let stopAt = TOP_FEED_MAX_PAGES;
  let hasError = false;

  const worker = async () => {
    while (!hasError) {
      const pageIndex = nextPage++;
      if (pageIndex >= stopAt || pageIndex >= TOP_FEED_MAX_PAGES) break;
      try {
        const response = await read<FeedResponse>(`/api/hn?feed=${section}&page=${pageIndex}`, fresh);
        assertFeedResponse(response);
        results.set(pageIndex, response);
        if (!response.more && pageIndex < stopAt) stopAt = pageIndex;
      } catch (err) {
        failures.set(pageIndex, err);
        hasError = true;
        break;
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(TOP_FEED_CONCURRENCY, TOP_FEED_MAX_PAGES - 1) }, worker),
  );

  // Assemble strictly in ascending page order so earlier parallel responses
  // never skip a failure or leak items past the first `more: false`.
  const collected: Item[] = [];
  for (let p = 0; p < TOP_FEED_MAX_PAGES; p++) {
    if (failures.has(p)) throw failures.get(p);
    const response = results.get(p);
    if (!response) {
      if (failures.size > 0) throw failures.values().next().value;
      break;
    }
    const remaining = TOP_FEED_MAX_ITEMS - collected.length;
    if (remaining <= 0) break;
    collected.push(...response.items.slice(0, remaining));
    if (!response.more) break;
  }

  return rankTopItems(collected);
}

type SectionState = {
  snapshot?: Item[];
  snapshotVersion: number;
  inFlight?: Promise<Item[]>;
  inFlightFresh: boolean;
};

export function createTopFeedLoader() {
  const sections = new Map<TopSortableSection, SectionState>();
  let nextVersion = 0;

  function stateFor(section: TopSortableSection): SectionState {
    let state = sections.get(section);
    if (!state) {
      state = { snapshotVersion: 0, inFlightFresh: false };
      sections.set(section, state);
    }
    return state;
  }

  function startScan(
    state: SectionState,
    section: TopSortableSection,
    read: TopFeedReader,
    fresh: boolean,
  ): Promise<Item[]> {
    const version = ++nextVersion;
    const task = scanTopSection(section, read, fresh)
      .then((ranked) => {
        if (version > state.snapshotVersion) {
          state.snapshot = ranked;
          state.snapshotVersion = version;
        }
        return ranked;
      })
      .finally(() => {
        if (state.inFlight === task) {
          state.inFlight = undefined;
          state.inFlightFresh = false;
        }
      });
    state.inFlight = task;
    state.inFlightFresh = fresh;
    return task;
  }

  async function loadPage(
    section: TopSortableSection,
    page: number,
    options: { read: TopFeedReader; fresh?: boolean },
  ): Promise<FeedResponse> {
    const safePage = Number.isFinite(page) ? Math.max(0, Math.floor(page)) : 0;
    const fresh = Boolean(options.fresh);
    const state = stateFor(section);
    const revalidate = fresh && safePage === 0;

    if (revalidate) {
      while (state.inFlight && !state.inFlightFresh) {
        await state.inFlight.catch(() => {});
      }
      const items = state.inFlight
        ? await state.inFlight
        : await startScan(state, section, options.read, true);
      return slicePage(items, safePage);
    }

    // Later pages reuse the existing snapshot for stable pagination, even if `fresh` is true.
    if (safePage > 0 && state.snapshot) {
      return slicePage(state.snapshot, safePage);
    }

    // Dedup against an active scan per section before launching a new one.
    if (state.inFlight) {
      return slicePage(await state.inFlight, safePage);
    }

    if (state.snapshot) {
      return slicePage(state.snapshot, safePage);
    }

    return slicePage(await startScan(state, section, options.read, false), safePage);
  }

  function reset(section?: TopSortableSection) {
    if (section) sections.delete(section);
    else sections.clear();
  }

  return { loadPage, reset };
}

const defaultLoader = createTopFeedLoader();

export function loadTopSectionPage(
  section: TopSortableSection,
  page: number,
  options: { read: TopFeedReader; fresh?: boolean },
): Promise<FeedResponse> {
  return defaultLoader.loadPage(section, page, options);
}

export function resetTopFeedCache(section?: TopSortableSection): void {
  defaultLoader.reset(section);
}

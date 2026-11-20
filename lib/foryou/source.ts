// For You data wiring: live HN candidate pool -> learned profile -> ranked page.
// Client-side only (reads localStorage); the server is never told what you like.
import type { Item } from "../hn.ts";
import { buildProfile, loadStore } from "./signals.ts";
import { hourSeed, mergeCandidates, rankForYou, type CandidateSource, type RankedItem } from "./rank.ts";

export type ForYouPage = { items: Item[]; more: boolean; reasons: Record<number, string> };
type Reader = <T>(path: string, fresh?: boolean) => Promise<T>;
type FeedPage = { items: Item[]; more?: boolean };
type Storage = Parameters<typeof loadStore>[0];

/** Page 0 pools top+new+best+show+ask; later pages pool top+best of that page. */
export function forYouSources(page: number): { feed: string; evergreen: boolean }[] {
  return page === 0
    ? [{ feed: "top", evergreen: true }, { feed: "best", evergreen: true }, { feed: "new", evergreen: false }, { feed: "show", evergreen: false }, { feed: "ask", evergreen: false }]
    : [{ feed: "top", evergreen: true }, { feed: "best", evergreen: true }];
}

/**
 * Loads one For You page. `served` carries ids already shown on earlier pages
 * of this session so a story never repeats; pass a fresh Set for page 0.
 */
export async function loadForYouPage(
  page: number,
  followed: readonly string[],
  options: { read: Reader; fresh?: boolean; now?: number; storage?: Storage; served?: Set<number> },
): Promise<ForYouPage> {
  const { read, fresh = false, now = Date.now(), served = new Set<number>() } = options;
  const storage = options.storage ?? (typeof localStorage === "undefined" ? undefined : localStorage);
  const sources = forYouSources(page);
  const pages = await Promise.all(sources.map(s =>
    read<FeedPage>(`/api/hn?feed=${s.feed}&page=${page}`, fresh).catch(() => ({ items: [], more: false }) as FeedPage)));
  const top = pages[0];
  if (!pages.some(p => p.items.length)) throw new Error("Couldn’t load Hacker News right now.");
  const candidateSources: CandidateSource[] = pages.map((p, index) => ({ items: p.items.filter(i => !served.has(i.id)), evergreen: sources[index].evergreen }));
  const profile = buildProfile(loadStore(storage), followed, now);
  const ranked: RankedItem[] = rankForYou(mergeCandidates(candidateSources, now), profile, { now, seed: hourSeed(now) + page });
  const reasons: Record<number, string> = {};
  for (const entry of ranked) {
    served.add(entry.item.id);
    if (entry.reason) reasons[entry.item.id] = entry.reason;
  }
  return { items: ranked.map(r => r.item), more: Boolean(top.more || pages[1]?.more), reasons };
}

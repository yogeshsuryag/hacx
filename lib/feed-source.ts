import { loadForYouPage } from "./foryou/source.ts";
import { isTopSortableSection, loadTopSectionPage, type SectionOrder } from "./top-feed.ts";
import { api, read, type FeedPageResponse, type FeedResponse, type FollowingResponse, type HacxPost } from "./client.ts";

export type { SectionOrder } from "./top-feed.ts";

/** `reasons` (For you only): item id -> "Because you follow X" style label. */
export type HomeFeedPage = FeedResponse & { posts?: HacxPost[]; reasons?: Record<number, string> };
let forYouServed = new Set<number>();
export async function loadHomeFeed(
  feed: string,
  page: number,
  interests: string[],
  followed: string[],
  fresh = false,
  order: SectionOrder = "default",
): Promise<HomeFeedPage> {
  if (feed === "following") {
    if (!followed.length) return { items: [], more: false };
    const names = encodeURIComponent(followed.join(","));
    const [data, social] = await Promise.all([
      read<FollowingResponse>(`/api/hn?action=following&names=${names}&page=${page}`, fresh),
      api<{ posts: HacxPost[]; more: boolean }>(`/api/social?authors=${names}&page=${page}`),
    ]);
    return { ...data, posts: social.posts, more: Boolean(data.more || social.more) };
  }
  if (order === "top" && isTopSortableSection(feed)) {
    return loadTopSectionPage(feed, page, { read, fresh, interests });
  }
  if (feed !== "foryou") return read<FeedPageResponse>(`/api/hn?feed=${feed}&page=${page}`, fresh);
  // For you: live top/best/new/show/ask ranked locally by lib/foryou (followed
  // topics = prefs.interests, plus learned signals in localStorage).
  if (page === 0) forYouServed = new Set<number>();
  const ranked = await loadForYouPage(page, interests, { read, fresh, served: forYouServed });
  return { items: ranked.items, more: ranked.more, reasons: ranked.reasons };
}

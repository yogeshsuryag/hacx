import { category, topicQuery } from "./hn.ts";
import { api, read, type FeedResponse, type HacxPost } from "./client.ts";

export type HomeFeedPage = FeedResponse & { posts?: HacxPost[] };
export async function loadHomeFeed(feed: string, page: number, interests: string[], followed: string[], fresh = false): Promise<HomeFeedPage> {
  if (feed === "following") {
    if (!followed.length) return { items: [], more: false };
    const names = encodeURIComponent(followed.join(","));
    const [data, social] = await Promise.all([
      read<FeedResponse>(`/api/hn?action=following&names=${names}&page=${page}`, fresh),
      api<{ posts: HacxPost[]; more: boolean }>(`/api/social?authors=${names}&page=${page}`),
    ]);
    return { ...data, posts: social.posts, more: Boolean(data.more || social.more) };
  }
  if (feed !== "foryou") return read<FeedResponse>(`/api/hn?feed=${feed}&page=${page}`, fresh);
  const live = await read<FeedResponse>(`/api/hn?feed=top&page=${page}`, fresh);
  const interest = interests[page % Math.max(1, interests.length)];
  const archive = await read<FeedResponse>(
    `/api/hn?action=search&q=${encodeURIComponent(interest ? topicQuery[interest] : "programming")}&page=${page}`, fresh,
  ).catch(() => ({ items: [] }));
  const ranked = [...live.items].sort((a, b) => Number(interests.includes(category(b))) - Number(interests.includes(category(a))));
  const seen = new Set<number>(), items = [];
  for (let index = 0; index < ranked.length; index++) {
    const item = ranked[index];
    if (!seen.has(item.id)) { items.push(item); seen.add(item.id); }
    if (index % 5 === 4) {
      const old = archive.items[Math.floor(index / 5)];
      if (old && !seen.has(old.id)) { items.push(old); seen.add(old.id); }
    }
  }
  return { items, more: live.more };
}

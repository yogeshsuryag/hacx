import { notificationResponse } from "@/lib/notification-api";
import {
  continueThread,
  getItem,
  getItems,
  getThread,
  isAlgoliaSearchResponse,
  isHNUser,
  upstream,
  type AlgoliaSearchResponse,
  type BriefItemResponse,
  type ChildrenResponse,
  type FeedPageResponse,
  type FollowingResponse,
  type HNUser,
  type ItemResponse,
  type SearchResponse,
  type ThreadTree,
  type UserResponse,
} from "@/lib/hn";
import { canonicalSearchResults } from "@/lib/search-results";
import { enforceRateLimit } from "@/lib/rate-limit";
import { EDGE_FEED, EDGE_ITEM, withEdgeCache } from "@/lib/edge-cache";
// t150u: public HN reads (no cookies involved) are shared at the edge, keyed by
// the full URL. Notifications are per-session and refresh=1 must hit upstream.
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const action = p.get("action") || "feed";
  const shared = action !== "notifications" && p.get("refresh") !== "1";
  return withEdgeCache(req, shared ? req.url : undefined, () => read(req));
}

async function read(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "read");
    if (limited) return limited;
    const p = new URL(req.url).searchParams,
      action = p.get("action") || "feed";
    const fresh = p.get("refresh") === "1";
    const itemById = (id: number) => getItem(id, fresh);
    const itemsById = (ids: number[]) => getItems(ids, fresh);
    const commentsById = (ids: number[]) => getItems(ids, fresh, { includeDeletedComments: true });
    const source = <T>(url: string) => upstream<T>(url, 60000, fresh);
    let result:
      | ThreadTree
      | ItemResponse
      | BriefItemResponse
      | ChildrenResponse
      | UserResponse
      | FollowingResponse
      | SearchResponse
      | FeedPageResponse;
    if (action === "thread") {
      const cursor = p.get("cursor");
      const id = Number(p.get("id"));
      if (cursor) {
        const tree = await continueThread(cursor, fresh);
        if (!tree) return Response.json({ error: "Invalid or unavailable thread cursor." }, { status: 400 });
        result = tree;
      } else {
        if (!Number.isSafeInteger(id) || id < 1)
          return Response.json({ error: "Invalid item." }, { status: 400 });
        const tree = await getThread(id, fresh);
        if (!tree) return Response.json({ error: "This post was not found." }, { status: 404 });
        result = tree;
      }
    } else if (action === "item") {
      const id = Number(p.get("id"));
      if (!Number.isSafeInteger(id) || id < 1)
        return Response.json({ error: "Invalid item." }, { status: 400 });
      const item = await itemById(id);
      if (!item)
        return Response.json(
          { error: "This post was not found." },
          { status: 404 },
        );
      // Reader, notifications and the in-app browser only need the story.
      // Skipping the 30-comment follow-up removes a second upstream wave.
      if (p.get("brief") === "1") {
        result = { item } satisfies BriefItemResponse;
      } else {
        result = {
          item,
          comments: await commentsById((item.kids || []).slice(0, 30)),
          loaded: Math.min(30, item.kids?.length || 0),
        } satisfies ItemResponse;
      }
    } else if (action === "children") {
      const ids = (p.get("ids") || "")
        .split(",")
        .map(Number)
        .filter((n) => Number.isSafeInteger(n) && n > 0)
        .slice(0, 30);
      result = { items: await commentsById(ids) } satisfies ChildrenResponse;
    } else if (action === "user") {
      const name = p.get("name") || "";
      if (!/^[\w-]{1,32}$/.test(name))
        return Response.json({ error: "Invalid username." }, { status: 400 });
      const user = await source<HNUser | null>(
        `https://hacker-news.firebaseio.com/v0/user/${name}.json`,
      );
      if (!user)
        return Response.json(
          { error: "This user was not found." },
          { status: 404 },
        );
      if (!isHNUser(user))
        throw new Error("Hacker News is temporarily unavailable. Try again.");
      const page = Math.max(0, Math.min(1000, Math.floor(Number(p.get("page")) || 0)));
      const submitted = Array.isArray(user.submitted) ? user.submitted : [];
      result = {
        user,
        items: await itemsById(
          submitted.slice(page * 24, (page + 1) * 24),
        ),
        more: submitted.length > (page + 1) * 24,
      } satisfies UserResponse;
    } else if (action === "following") {
      const names = (p.get("names") || "")
        .split(",")
        .filter((n) => /^[\w-]{1,32}$/.test(n))
        .slice(0, 100);
      const authors = await Promise.all(
        names.map((name) =>
          source<HNUser | null>(
            `https://hacker-news.firebaseio.com/v0/user/${name}.json`,
          ),
        ),
      );
      const page = Math.max(0, Math.min(20, Math.floor(Number(p.get("page")) || 0)));
      const ids = [...new Set(authors.flatMap((u) => Array.isArray(u?.submitted) ? u.submitted : []))].sort(
        (a, b) => b - a,
      );
      result = {
        items: await itemsById(ids.slice(page * 24, (page + 1) * 24)),
        more: ids.length > (page + 1) * 24,
      } satisfies FollowingResponse;
    } else if (action === "notifications") {
      return notificationResponse(req);
    } else if (action === "search") {
      const q = (p.get("q") || "").slice(0, 300),
        page = Math.max(0, Math.min(100, Math.floor(Number(p.get("page")) || 0))),
        tags = p.get("type") === "comment" ? "comment" : "story";
      const params = new URLSearchParams({
          query: q,
          tags,
          hitsPerPage: "24",
          page: String(page),
        }),
        period = p.get("period");
      if (period === "day" || period === "week" || period === "year")
        params.set(
          "numericFilters",
          `created_at_i>${Math.floor(Date.now() / 1000) - (period === "day" ? 86400 : period === "week" ? 604800 : 31536000)}`,
        );
      const data = await source<AlgoliaSearchResponse | null>(
        `https://hn.algolia.com/api/v1/${p.get("sort") === "new" ? "search_by_date" : "search"}?${params}`,
      );
      if (!isAlgoliaSearchResponse(data))
        throw new Error("Hacker News search is temporarily unavailable. Try again.");
      result = {
        items: await canonicalSearchResults(data.hits, itemsById),
        pages: data.nbPages,
        total: data.nbHits,
      } satisfies SearchResponse;
    } else {
      const feed = p.get("feed") || "top";
      if (!["top", "new", "best", "ask", "show", "job"].includes(feed))
        return Response.json({ error: "Unknown feed." }, { status: 400 });
      const page = Math.max(0, Math.min(20, Math.floor(Number(p.get("page")) || 0))),
        ids = await source<number[] | null>(
          `https://hacker-news.firebaseio.com/v0/${feed}stories.json`,
        );
      if (!Array.isArray(ids))
        throw new Error("Hacker News is temporarily unavailable. Try again.");
      result = {
        items: await itemsById(ids.slice(page * 24, (page + 1) * 24)),
        more: ids.length > (page + 1) * 24,
        pages: Math.ceil(ids.length / 24),
      } satisfies FeedPageResponse;
    }
    return Response.json(result, {
      headers: {
        "Cache-Control": fresh
          ? "no-store"
          : ["feed", "search", "following"].includes(action) ? EDGE_FEED : EDGE_ITEM,
      },
    });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Could not load Hacker News." },
      { status: 502 },
    );
  }
}

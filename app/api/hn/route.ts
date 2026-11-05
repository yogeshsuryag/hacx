import { getItem, getItems, upstream, type Item } from "@/lib/hn";
export async function GET(req: Request) {
  try {
    const p = new URL(req.url).searchParams,
      action = p.get("action") || "feed";
    const fresh = p.get("refresh") === "1";
    const itemById = (id: number) => getItem(id, fresh);
    const itemsById = (ids: number[]) => getItems(ids, fresh);
    const source = <T>(url: string) => upstream<T>(url, 60000, fresh);
    let result: unknown;
    if (action === "item") {
      const id = Number(p.get("id"));
      if (!Number.isSafeInteger(id) || id < 1)
        return Response.json({ error: "Invalid item." }, { status: 400 });
      const item = await itemById(id);
      if (!item)
        return Response.json(
          { error: "This post was not found." },
          { status: 404 },
        );
      result = {
        item,
        comments: await itemsById((item.kids || []).slice(0, 30)),
      };
    } else if (action === "children") {
      const ids = (p.get("ids") || "")
        .split(",")
        .map(Number)
        .filter((n) => Number.isSafeInteger(n) && n > 0)
        .slice(0, 30);
      result = { items: await itemsById(ids) };
    } else if (action === "user") {
      const name = p.get("name") || "";
      if (!/^[\w-]{1,32}$/.test(name))
        return Response.json({ error: "Invalid username." }, { status: 400 });
      const user = await source<{ id: string; submitted: number[] } | null>(
        `https://hacker-news.firebaseio.com/v0/user/${name}.json`,
      );
      if (!user)
        return Response.json(
          { error: "This user was not found." },
          { status: 404 },
        );
      const page = Math.max(0, Math.min(1000, Number(p.get("page")) || 0));
      result = {
        user,
        items: await itemsById(
          (user.submitted || []).slice(page * 24, (page + 1) * 24),
        ),
        more: (user.submitted || []).length > (page + 1) * 24,
      };
    } else if (action === "following") {
      const names = (p.get("names") || "")
        .split(",")
        .filter((n) => /^[\w-]{1,32}$/.test(n))
        .slice(0, 100);
      const authors = await Promise.all(
        names.map((name) =>
          source<{ submitted: number[] } | null>(
            `https://hacker-news.firebaseio.com/v0/user/${name}.json`,
          ),
        ),
      );
      const page = Math.max(0, Math.min(20, Number(p.get("page")) || 0));
      const ids = [...new Set(authors.flatMap((u) => u?.submitted || []))].sort(
        (a, b) => b - a,
      );
      result = {
        items: await itemsById(ids.slice(page * 24, (page + 1) * 24)),
        more: ids.length > (page + 1) * 24,
      };
    } else if (action === "notifications") {
      const name = p.get("name") || "";
      if (!/^[\w-]{1,32}$/.test(name))
        return Response.json({ error: "Invalid username." }, { status: 400 });
      const author = await source<{ submitted: number[] } | null>(
        `https://hacker-news.firebaseio.com/v0/user/${name}.json`,
      );
      const own = await itemsById((author?.submitted || []).slice(0, 15));
      const ids = own.flatMap((i) => i.kids || []).slice(0, 60);
      const replies = await itemsById(ids);
      result = {
        items: replies
          .filter((i) => i.by !== name)
          .sort((a, b) => b.time - a.time),
      };
    } else if (action === "search") {
      const q = (p.get("q") || "").slice(0, 300),
        page = Math.max(0, Math.min(100, Number(p.get("page")) || 0)),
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
      const data = await source<{
        hits: Record<string, unknown>[];
        nbPages: number;
        nbHits: number;
      }>(
        `https://hn.algolia.com/api/v1/${p.get("sort") === "new" ? "search_by_date" : "search"}?${params}`,
      );
      result = {
        items: data.hits.map(
          (h) =>
            ({
              id: Number(h.objectID),
              type: tags,
              by: h.author,
              title: h.title || h.story_title,
              text: h.comment_text || h.story_text,
              url: h.url,
              time: h.created_at_i,
              score: h.points,
              descendants: h.num_comments,
              parent: h.parent_id,
            }) as Item,
        ),
        pages: data.nbPages,
        total: data.nbHits,
      };
    } else {
      const feed = p.get("feed") || "top";
      if (!["top", "new", "best", "ask", "show", "job"].includes(feed))
        return Response.json({ error: "Unknown feed." }, { status: 400 });
      const page = Math.max(0, Math.min(20, Number(p.get("page")) || 0)),
        ids = await source<number[]>(
          `https://hacker-news.firebaseio.com/v0/${feed}stories.json`,
        );
      result = {
        items: await itemsById(ids.slice(page * 24, (page + 1) * 24)),
        more: ids.length > (page + 1) * 24,
      };
    }
    return Response.json(result, {
      headers: {
        "Cache-Control": fresh
          ? "no-store"
          : "public, max-age=30, stale-while-revalidate=60",
      },
    });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Could not load Hacker News." },
      { status: 502 },
    );
  }
}

import { env } from "cloudflare:workers";
import { apiError, e2eSession, session } from "./account";
import { getItems, upstream, type HNUser } from "./hn";
import { notificationBatch, type NotificationQuery } from "./notification-batch";
import { searchReplies, type SearchPage } from "./reply-search";

export async function notificationResponse(req: Request) {
  try {
    const p = new URL(req.url).searchParams;
    const fake = e2eSession(req);
    if (fake) {
      if ((p.get("owner") || p.get("name") || fake.username) !== fake.username)
        return apiError(new Error("The signed-in account has changed. Please reload Hacx."), 401);
      const fixture = env.HACX_HN_FIXTURE_URL;
      if (!fixture) return apiError(new Error("E2E fixture is unavailable."), 503);
      const response = await fetch(new URL("/e2e/notifications", fixture));
      if (!response.ok) return apiError(new Error("E2E fixture could not load replies."), 503);
      return Response.json(await response.json(), { headers: { "Cache-Control": "no-store" } });
    }
    const s = await session(req);
    if (!s) return apiError(new Error("Sign in to view your replies."), 401);
    const owner = p.get("owner") || p.get("name") || s.username;
    if (owner !== s.username)
      return apiError(new Error("The signed-in account has changed. Please reload Hacx."), 401);
    const number = (key: string, fallback?: number) => {
      const raw = p.get(key);
      if (raw === null) return fallback;
      const value = Number(raw);
      if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value))
        throw new Error("Invalid reply cursor.");
      return value;
    };
    let query: NotificationQuery;
    try {
      const through = number("through", Math.floor(Date.now() / 1000))!;
      const after = number("after"), time = number("beforeTime"), id = number("beforeId");
      const cut = number("cut"), scan = p.get("scan") || undefined;
      if (through > Math.floor(Date.now() / 1000) + 60 || through < 1 ||
          (after !== undefined && after > through) || (cut !== undefined && cut > through) ||
          (time === undefined) !== (id === undefined) ||
          (time !== undefined && (time > through || time < 1 || !id)) ||
          (scan && (scan[0] !== (after === undefined ? "p" : "t") || !/^[pt]\d{1,16}$/.test(scan) || !Number.isSafeInteger(Number(scan.slice(1))))))
        throw new Error("Invalid reply cursor.");
      query = { through, after, cut, scan, before: time && id ? { time, id } : undefined };
    } catch (error) { return apiError(error, 400); }
    const author = await upstream<HNUser | null>(
      `https://hacker-news.firebaseio.com/v0/user/${encodeURIComponent(owner)}.json`, 60000, true,
    );
    const submitted = Array.isArray(author?.submitted) ? author.submitted : [];
    const result = await notificationBatch(submitted, author?.id || owner, query, {
      search: (parents, range, recent) => searchReplies(parents, author?.id || owner, range,
        (params) => upstream<SearchPage>(`https://hn.algolia.com/api/v1/search_by_date?${params}`, 60000, true),
        recent ? "recent" : "parents"),
      verify: (ids) => getItems(ids, true),
    });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error, 503); }
}

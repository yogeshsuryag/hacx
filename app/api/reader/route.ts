import { getItem } from "@/lib/hn";
import { fetchArticle } from "@/lib/reader";
import { enforceRateLimit } from "@/lib/rate-limit";

const cache = new Map<number, { article: Awaited<ReturnType<typeof fetchArticle>>; expires: number }>();

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, "read");
  if (limited) return limited;
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!Number.isSafeInteger(id) || id < 1) return Response.json({ error: "Invalid post." }, { status: 400 });
  const hit = cache.get(id);
  if (hit && hit.expires > Date.now()) return Response.json(hit.article, { headers: { "Cache-Control": "public, max-age=3600" } });
  try {
    const item = await getItem(id);
    if (!item?.url) throw new Error("This post has no article link.");
    const article = await fetchArticle(item.url);
    if (cache.size > 200) cache.clear();
    cache.set(id, { article, expires: Date.now() + 3600000 });
    return Response.json(article, { headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "The article could not be loaded." }, { status: 502, headers: { "Cache-Control": "public, max-age=60" } });
  }
}

import { getItem, safeUrl } from "@/lib/hn";
import { inspectLink, LINK_CACHE_VERSION } from "@/lib/link-preview";
import { enforceRateLimit } from "@/lib/rate-limit";
import { cacheKey, EDGE_LONG, withEdgeCache } from "@/lib/edge-cache";
import { linkStore } from "@/lib/cache-bindings";

// The Article view's content: the same cached extraction as the card, with the
// body already passed through the reader allowlist sanitizer (lib/reader.ts).
export async function GET(request: Request) {
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!Number.isSafeInteger(id) || id < 1) return Response.json({ error: "Invalid post." }, { status: 400 });
  return withEdgeCache(request, `${cacheKey(request, ["id"])}&v=${LINK_CACHE_VERSION}`, async () => {
    const limited = await enforceRateLimit(request, "read");
    if (limited) return limited;
    try {
      const item = await getItem(id);
      const url = safeUrl(item?.url);
      if (!url) throw new Error("This post has no article link.");
      const { article } = await inspectLink(id, url, fetch, linkStore(), true);
      if (!article) throw new Error("No readable article content was found.");
      return Response.json(article, { headers: { "Cache-Control": EDGE_LONG } });
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : "The article could not be loaded." }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }
  });
}

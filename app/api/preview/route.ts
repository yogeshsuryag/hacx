import { getItem, safeUrl } from "@/lib/hn";
import { inspectLink, LINK_CACHE_VERSION } from "@/lib/link-preview";
import { enforceRateLimit } from "@/lib/rate-limit";
import { cacheKey, EDGE_LONG, SHORT, withEdgeCache } from "@/lib/edge-cache";
import { linkStore } from "@/lib/cache-bindings";

// Round 19: card metadata for a story (kind, title, excerpt, cover, site).
// Keyed by post id only; the URL always comes from HN, never the client. The
// fetch goes through the shared SSRF guard in lib/reader.ts (see lib/link-preview.ts).
// t150u: edge cache -> in-memory L1 -> D1 L2 -> fetch.
export async function GET(req: Request) {
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isSafeInteger(id) || id < 1) return Response.json({ error: "Invalid post." }, { status: 400 });
  return withEdgeCache(req, `${cacheKey(req, ["id"])}&v=${LINK_CACHE_VERSION}`, async () => {
    const limited = await enforceRateLimit(req, "read");
    if (limited) return limited;
    try {
      const item = await getItem(id);
      const url = safeUrl(item?.url);
      if (!url) return Response.json({}, { headers: { "Cache-Control": EDGE_LONG } });
      const { preview, transient } = await inspectLink(id, url, fetch, linkStore());
      return Response.json(preview, { headers: { "Cache-Control": transient ? SHORT : EDGE_LONG } });
    } catch {
      return Response.json({}, { headers: { "Cache-Control": SHORT } });
    }
  });
}

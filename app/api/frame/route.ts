import { getItem } from "@/lib/hn";
import { createFrameCache, devFixtureURL, devFixtureValidator, inspectFrame } from "@/lib/frame";
import { enforceRateLimit } from "@/lib/rate-limit";
import { cacheKey, EDGE_LONG, withEdgeCache } from "@/lib/edge-cache";
import { linkStore } from "@/lib/cache-bindings";
import type { FrameResult } from "@/lib/frame";

const cache = createFrameCache();

export async function GET(request: Request) {
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!Number.isSafeInteger(id) || id < 1) return Response.json({ error: "Invalid post." }, { status: 400 });
  return withEdgeCache(request, cacheKey(request, ["id"]), () => check(request, id));
}

// t150u: edge cache -> in-memory L1 -> D1 L2 -> header check.
async function check(request: Request, id: number) {
  const limited = await enforceRateLimit(request, "read");
  if (limited) return limited;
  const hit = cache.get(id);
  if (hit) return Response.json(hit, { headers: { "Cache-Control": EDGE_LONG } });
  const store = linkStore();
  const persisted = await store?.get<FrameResult>(id, "frame");
  if (persisted?.finalUrl) {
    cache.set(id, persisted);
    return Response.json(persisted, { headers: { "Cache-Control": EDGE_LONG } });
  }
  try {
    const item = await getItem(id);
    if (!item?.url) throw new Error("This post has no article link.");
    // The dev-only fixture serves loopback stand-ins; production keeps the
    // public URL and the full SSRF guard. Never accept a URL from the client.
    // Dev-only stand-ins for the two browser-journey stories. Production never
    // reaches this branch: devFixtureURL has no fixture base outside dev.
    const devPage = import.meta.env?.DEV === true
      ? ({ 1988: "/e2e/frame-ok", 1989: "/e2e/frame-deny" } as Record<number, string>)[id]
      : undefined;
    const fixture = devPage ? devFixtureURL(item.url, devPage) : undefined;
    const fixtureOrigin = fixture ? new URL(fixture).origin : undefined;
    const result = await inspectFrame(fixture || item.url, {
      validate: fixture ? devFixtureValidator(fixture) : undefined,
      secure: (final) => final.protocol === "https:" || (!!fixtureOrigin && final.origin === fixtureOrigin),
    });
    // A non-OK upstream ("unavailable") or bot challenge may be transient: answer,
    // but keep it out of long-lived caches so the next visitor re-checks.
    if (result.reason === "unavailable" || result.reason === "challenge") return Response.json(result, { headers: { "Cache-Control": "public, max-age=60" } });
    cache.set(id, result);
    await store?.put(id, "frame", result);
    return Response.json(result, { headers: { "Cache-Control": EDGE_LONG } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "The article could not be checked." }, { status: 502, headers: { "Cache-Control": "public, max-age=60" } });
  }
}

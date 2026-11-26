/**
 * Free-tier caching (t150u). Public, cookie-independent GET responses go
 * through Cloudflare's edge Cache API so repeat visitors in a data centre are
 * served without re-running the route (no upstream fetch, no D1 read).
 * Only 200 responses that carry `s-maxage` and no `Set-Cookie` are stored;
 * errors, transient fallbacks and anything session-dependent never are.
 */
export const EDGE_LONG = "public, max-age=1800, s-maxage=21600, stale-while-revalidate=86400";
export const EDGE_FEED = "public, max-age=60, s-maxage=120, stale-while-revalidate=300";
export const EDGE_ITEM = "public, max-age=60, s-maxage=300, stale-while-revalidate=600";
export const SHORT = "public, max-age=60";

type EdgeStore = Pick<Cache, "match" | "put">;

/** `caches.default` on Workers; undefined in Node, tests and dev. */
export function edgeStore(): EdgeStore | undefined {
  if (import.meta.env?.DEV) return undefined;
  const store = (globalThis as { caches?: { default?: EdgeStore } }).caches?.default;
  return store && typeof store.match === "function" ? store : undefined;
}

/** True when a response may be shared by every visitor. */
export function shareable(response: Response) {
  const control = response.headers.get("cache-control") || "";
  return response.status === 200 && /\bpublic\b/.test(control) && /\bs-maxage=\d+/.test(control)
    && !/\b(no-store|private)\b/.test(control) && !response.headers.has("set-cookie");
}

/**
 * Serve `request` from the edge cache, or compute, store and tag it.
 * `key` is the canonical URL (only the params that change the body), so
 * cache-busting query noise cannot fill the cache. Requests that carry
 * credentials are never answered from or written to the shared cache.
 */
export async function withEdgeCache(
  request: Request,
  key: string | undefined,
  compute: () => Promise<Response>,
  store: EdgeStore | undefined = edgeStore(),
): Promise<Response> {
  if (!store || !key || request.method !== "GET" || request.headers.has("authorization")) return compute();
  const cacheKey = new Request(key, { method: "GET" });
  const hit = await store.match(cacheKey).catch(() => undefined);
  if (hit) {
    const response = new Response(hit.body, hit);
    response.headers.set("X-Hacx-Cache", "HIT");
    return response;
  }
  const response = await compute();
  if (!shareable(response)) return response;
  await store.put(cacheKey, response.clone()).catch(() => {});
  const tagged = new Response(response.body, response);
  tagged.headers.set("X-Hacx-Cache", "MISS");
  return tagged;
}

/** Canonical key: origin + path + the named params in a fixed order. */
export function cacheKey(request: Request, params: string[]) {
  const url = new URL(request.url);
  const out = new URLSearchParams();
  for (const name of params) {
    const value = url.searchParams.get(name);
    if (value !== null) out.set(name, value);
  }
  return `${url.origin}${url.pathname}?${out}`;
}

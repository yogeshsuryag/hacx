import test from "node:test";
import assert from "node:assert/strict";
import { cacheKey, EDGE_LONG, SHORT, shareable, withEdgeCache } from "../lib/edge-cache.ts";
import { d1Cache, PERSIST_MAX_BYTES } from "../lib/persistent-cache.ts";
import { clearLinkCache, inspectLink } from "../lib/link-preview.ts";

function memoryEdge() {
  const map = new Map<string, Response>();
  return {
    map,
    async match(key: RequestInfo | URL) { const r = map.get(new Request(key as RequestInfo).url); return r?.clone(); },
    async put(key: RequestInfo | URL, response: Response) { map.set(new Request(key as RequestInfo).url, response); },
  } as unknown as Cache & { map: Map<string, Response> };
}

function fakeD1(clock: { now: number }) {
  const rows = new Map<string, { value: string; expires: number }>();
  let writes = 0;
  const db = {
    prepare(sql: string) {
      return {
        bind(...v: unknown[]) {
          return {
            async first<T>() {
              const row = rows.get(`${v[0]}:${v[1]}`);
              return (row && row.expires > (v[2] as number) ? { value: row.value } : null) as T | null;
            },
            async run() {
              if (sql.startsWith("INSERT")) { writes++; rows.set(`${v[0]}:${v[1]}`, { value: v[2] as string, expires: v[3] as number }); }
              if (sql.startsWith("DELETE")) for (const [k, r] of rows) if (r.expires < (v[0] as number)) rows.delete(k);
              return {};
            },
          };
        },
      };
    },
  };
  return { db, rows, get writes() { return writes; }, clock };
}

const req = (url: string, init?: RequestInit) => new Request(url, init);

test("edge cache: miss computes and stores, hit skips compute; key ignores noise params", async () => {
  const edge = memoryEdge();
  let calls = 0;
  const compute = async () => { calls++; return Response.json({ ok: 1 }, { headers: { "Cache-Control": EDGE_LONG } }); };
  const a = req("https://hacx.test/api/preview?id=7&bust=1");
  const first = await withEdgeCache(a, cacheKey(a, ["id"]), compute, edge);
  assert.equal(first.headers.get("x-hacx-cache"), "MISS");
  const b = req("https://hacx.test/api/preview?bust=2&id=7");
  const second = await withEdgeCache(b, cacheKey(b, ["id"]), compute, edge);
  assert.equal(second.headers.get("x-hacx-cache"), "HIT");
  assert.deepEqual(await second.json(), { ok: 1 });
  assert.equal(calls, 1);
  assert.equal(cacheKey(b, ["id"]), "https://hacx.test/api/preview?id=7");
});

test("edge cache never stores errors, short/transient, private, cookie-setting or credentialed responses", async () => {
  const edge = memoryEdge();
  const cases: Array<[Request, Response]> = [
    [req("https://hacx.test/a?id=1"), Response.json({ error: 1 }, { status: 502, headers: { "Cache-Control": EDGE_LONG } })],
    [req("https://hacx.test/a?id=2"), Response.json({}, { headers: { "Cache-Control": SHORT } })],
    [req("https://hacx.test/a?id=3"), Response.json({}, { headers: { "Cache-Control": "private, s-maxage=60" } })],
    [req("https://hacx.test/a?id=4"), Response.json({}, { headers: { "Cache-Control": EDGE_LONG, "Set-Cookie": "s=1" } })],
    [req("https://hacx.test/a?id=5", { headers: { authorization: "Bearer x" } }), Response.json({}, { headers: { "Cache-Control": EDGE_LONG } })],
    [req("https://hacx.test/a?id=6", { method: "POST" }), Response.json({}, { headers: { "Cache-Control": EDGE_LONG } })],
  ];
  for (const [request, response] of cases) await withEdgeCache(request, cacheKey(request, ["id"]), async () => response, edge);
  assert.equal(edge.map.size, 0);
  assert.equal(shareable(Response.json({}, { headers: { "Cache-Control": EDGE_LONG } })), true);
});

test("without caches (Node, tests, dev) the route simply runs", async () => {
  let calls = 0;
  const r = await withEdgeCache(req("https://hacx.test/a?id=1"), "https://hacx.test/a?id=1", async () => { calls++; return new Response("x"); }, undefined);
  assert.equal(await r.text(), "x");
  assert.equal(calls, 1);
});

test("D1 cache: hit before TTL, miss after; oversize values are skipped; failures are swallowed", async () => {
  const clock = { now: 1_000 };
  const fake = fakeD1(clock);
  const store = d1Cache(fake.db, () => clock.now, 0)!;
  await store.put(1, "link", { a: 1 }, 1000);
  assert.deepEqual(await store.get(1, "link"), { a: 1 });
  assert.equal(await store.get(1, "frame"), undefined, "kind is part of the key");
  clock.now += 1001;
  assert.equal(await store.get(1, "link"), undefined, "expired");
  await store.put(2, "link", { big: "x".repeat(PERSIST_MAX_BYTES) });
  assert.equal(fake.rows.has("2:link"), false);
  const broken = d1Cache({ prepare() { throw new Error("D1 down"); } } as never)!;
  assert.equal(await broken.get(1, "link"), undefined);
  await broken.put(1, "link", {});
  assert.equal(d1Cache(undefined), undefined);
});

test("inspectLink: L1 then D1 L2 before fetching; writes D1 once per miss; transient failures never hit D1", async () => {
  clearLinkCache();
  const clock = { now: Date.now() };
  const fake = fakeD1(clock);
  const store = d1Cache(fake.db, () => clock.now, 0)!;
  let fetches = 0;
  const ok = async () => { fetches++; return new Response("<html><head><title>Hello</title></head><body><p>x</p></body></html>", { headers: { "content-type": "text/html" } }); };
  await inspectLink(910001, "https://blog.example.com/a", ok, store);
  await inspectLink(910001, "https://blog.example.com/a", ok, store);
  assert.equal(fetches, 1);
  assert.equal(fake.writes, 1);
  clearLinkCache();
  const fromD1 = await inspectLink(910001, "https://blog.example.com/a", ok, store);
  assert.equal(fetches, 1, "served from D1 after an isolate restart");
  assert.equal(fromD1.preview.title, "Hello");

  const down = async () => { fetches++; return new Response("busy", { status: 503 }); };
  const failed = await inspectLink(910002, "https://blog.example.com/b", down, store);
  assert.equal(failed.transient, true);
  const thrown = await inspectLink(910003, "https://blog.example.com/c", async () => { throw new Error("timeout"); }, store);
  assert.equal(thrown.transient, true);
  assert.equal(fake.writes, 1, "no D1 writes for 5xx or timeouts");
  clearLinkCache();
});

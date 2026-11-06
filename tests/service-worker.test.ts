import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { MessageChannel } from "node:worker_threads";

const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
function worker(clients: Record<string, unknown> = {}, response = Response.json({ ok: true })) {
  const handlers = new Map<string, (event: any) => void>();
  let writes = 0;
  runInNewContext(source, {
    self: { addEventListener: (name: string, handler: (event: any) => void) => handlers.set(name, handler) },
    location: { origin: "https://hacx.test" }, URL, Response, MessageChannel, setTimeout, clearTimeout,
    clients,
    fetch: async () => response,
    caches: { open: async () => ({ match: async () => undefined,
      put: async () => { writes++; }, keys: async () => [] }) },
  });
  return { handlers, writes: () => writes };
}

test("private notification endpoints bypass offline caching and no-store responses stay out", async () => {
  const { handlers, writes } = worker({}, Response.json({}, { headers: { "Cache-Control": "no-store" } }));
  for (const path of ["/api/notifications?owner=alice", "/api/hn?action=notifications&name=alice"]) {
    handlers.get("fetch")!({ request: new Request("https://hacx.test" + path),
      respondWith: () => assert.fail("Personal replies must bypass the public cache") });
  }
  let result!: Promise<Response>;
  handlers.get("fetch")!({ request: new Request("https://hacx.test/api/hn?feed=top"),
    respondWith: (value: Promise<Response>) => { result = value; } });
  assert.equal((await result).status, 200);
  assert.equal(writes(), 0);
});

test("notification clicks focus an existing app and preserve its client navigation", async () => {
  const calls: string[] = [];
  const { handlers } = worker({
    matchAll: async () => [{ url: "https://hacx.test/", focus: async () => calls.push("focus"),
      postMessage: (message: any, ports: any[]) => {
        calls.push(message.url);
        ports[0].postMessage("navigated"); ports[0].close();
      }, navigate: () => assert.fail("An acknowledging app must retain its screens") }],
    openWindow: () => assert.fail("An existing app must not open a duplicate window"),
  });
  let done!: Promise<void>;
  handlers.get("notificationclick")!({
    notification: { close() {}, data: { url: "/?post=123" } },
    waitUntil: (value: Promise<void>) => { done = value; },
  });
  await done;
  assert.deepEqual(calls, ["focus", "https://hacx.test/?post=123"]);
});

test("older app windows receive a navigation fallback and external destinations stay same-origin", async () => {
  let destination = "";
  const { handlers } = worker({ matchAll: async () => [{
    url: "https://hacx.test/", focus: async () => {}, postMessage() {},
    navigate: async (url: string) => { destination = url; },
  }] });
  let done!: Promise<void>;
  handlers.get("notificationclick")!({
    notification: { close() {}, data: { url: "https://evil.example/" } },
    waitUntil: (value: Promise<void>) => { done = value; },
  });
  await done;
  assert.equal(destination, "https://hacx.test/");
});

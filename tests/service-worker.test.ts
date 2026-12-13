import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { MessageChannel } from "node:worker_threads";

const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8").replace(/^import .*?;\n/, "");
function worker(clients: Record<string, unknown> = {}, response = Response.json({ ok: true }), storage: {
  open?: () => Promise<unknown>;
  match?: (request: Request | string) => Promise<Response | undefined>;
  put?: () => Promise<void>;
  keys?: () => Promise<Request[]>;
  delete?: (request: Request) => Promise<boolean>;
  list?: () => Promise<string[]>;
  remove?: () => Promise<boolean>;
  fetch?: typeof fetch;
  pushState?: () => Promise<unknown>;
  seenPush?: (key: string) => Promise<boolean>;
  markPushSeen?: (key: string) => Promise<void>;
  locks?: { request: (name: string, callback: () => Promise<void>) => Promise<void> };
  showNotification?: (title: string, options: unknown) => Promise<void>;
} = {}) {
  const handlers = new Map<string, (event: any) => void>();
  let writes = 0;
  let claims = 0, skips = 0;
  runInNewContext(source, {
    self: { addEventListener: (name: string, handler: (event: any) => void) => handlers.set(name, handler),
      registration: { showNotification: storage.showNotification || (async () => {}) },
      navigator: storage.locks ? { locks: storage.locks } : undefined,
      skipWaiting: () => { skips++; }, clients: { claim: async () => { claims++; } } },
    location: { origin: "https://hacx.test" }, URL, Response, MessageChannel, setTimeout, clearTimeout, AbortSignal,
    readPushState: storage.pushState || (async () => null),
    PUSH_STORE_VERSION: 2,
    seenPush: storage.seenPush || (async () => false), markPushSeen: storage.markPushSeen || (async () => {}),
    clients,
    fetch: storage.fetch || (async () => response),
    caches: { keys: storage.list || (async () => []), delete: storage.remove || (async () => true),
      open: storage.open || (async () => ({ match: storage.match || (async () => undefined),
      put: storage.put || (async () => { writes++; }), keys: storage.keys || (async () => []),
      delete: storage.delete || (async () => true) })) },
  });
  return { handlers, writes: () => writes, claims: () => claims, skips: () => skips };
}

async function interceptedRead(storage: Parameters<typeof worker>[2], path = "/api/hn?feed=top", response = Response.json({ items: [{ id: 123 }] })) {
  const { handlers } = worker({}, response, storage);
  let result!: Promise<Response>;
  const background: Promise<unknown>[] = [];
  handlers.get("fetch")!({ request: new Request("https://hacx.test" + path),
    respondWith: (value: Promise<Response>) => { result = value; },
    waitUntil: (value: Promise<unknown>) => { background.push(value); } });
  const responseResult = await result;
  await Promise.all(background);
  return responseResult;
}

test("unavailable cache storage cannot break an online HN read", async () => {
  for (const open of [async () => { throw new Error("Storage disabled"); }, () => { throw new Error("Storage denied"); }]) {
    const result = await interceptedRead({ open });
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { items: [{ id: 123 }] });
  }
});

test("a full cache cannot replace a successful network response with an offline error", async () => {
  const result = await interceptedRead({ put: async () => { throw new Error("Quota exceeded"); } });
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { items: [{ id: 123 }] });
});

test("a corrupt asset cache falls through to the network", async () => {
  const result = await interceptedRead({ match: async () => { throw new Error("Cache read failed"); } }, "/_next/static/app.js", new Response("application bundle"));
  assert.equal(result.status, 200);
  assert.equal(await result.text(), "application bundle");
});

test("cache cleanup failures preserve a successful response", async () => {
  const result = await interceptedRead({ keys: async () => { throw new Error("Cache scan failed"); } });
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { items: [{ id: 123 }] });
});

test("offline reads still use previously cached public content", async () => {
  const result = await interceptedRead({ fetch: async () => { throw new Error("Offline"); },
    match: async () => Response.json({ items: [{ id: 99 }] }) });
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { items: [{ id: 99 }] });
});

test("unavailable storage and network produce an actionable offline response", async () => {
  const result = await interceptedRead({ fetch: async () => { throw new Error("Offline"); },
    open: async () => { throw new Error("Storage disabled"); } });
  assert.equal(result.status, 503);
  assert.match(await result.text(), /Reconnect/);
});

test("worker installation and activation survive unavailable cache storage", async () => {
  const { handlers, claims, skips } = worker({}, undefined, {
    open: async () => { throw new Error("Storage disabled"); },
    list: async () => { throw new Error("Storage disabled"); },
  });
  let done!: Promise<void>;
  handlers.get("install")!({ waitUntil: (value: Promise<void>) => { done = value; } });
  await done;
  assert.equal(skips(), 0);
  handlers.get("activate")!({ waitUntil: (value: Promise<void>) => { done = value; } });
  await done;
  assert.equal(claims(), 1);
});

test("slow cache writes do not hold up an online feed", { timeout: 1000 }, async () => {
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const { handlers } = worker({}, Response.json({ items: [] }), { put: () => blocked });
  let response!: Promise<Response>, background: Promise<void> | undefined;
  handlers.get("fetch")!({ request: new Request("https://hacx.test/api/hn?feed=top"),
    respondWith: (value: Promise<Response>) => { response = value; },
    waitUntil: (value: Promise<void>) => { background = value; } });
  try { assert.equal((await response).status, 200); }
  finally { release(); await background; }
});

test("public-content eviction never removes the offline launch shell", async () => {
  let removed = "";
  await interceptedRead({
    keys: async () => [new Request("https://hacx.test/"),
      ...Array.from({ length: 300 }, (_, id) => new Request(`https://hacx.test/api/preview?id=${id}`))],
    delete: async request => { removed = request.url; return true; },
  });
  assert.equal(removed, "https://hacx.test/api/preview?id=0");
});

test("a failed upstream read uses cached content but cache failures preserve the upstream error", async () => {
  const cached = await interceptedRead({ match: async () => Response.json({ items: [{ id: 88 }] }) },
    undefined, Response.json({ error: "Upstream unavailable" }, { status: 502 }));
  assert.deepEqual(await cached.json(), { items: [{ id: 88 }] });
  const unavailable = await interceptedRead({ match: async () => { throw new Error("Cache read failed"); } },
    undefined, Response.json({ error: "Upstream unavailable" }, { status: 502 }));
  assert.equal(unavailable.status, 502);
  assert.deepEqual(await unavailable.json(), { error: "Upstream unavailable" });
});

test("an offline deep link falls back to the cached /feed application shell", async () => {
  const { handlers } = worker({}, undefined, { fetch: async () => { throw new Error("Offline"); },
    match: async key => typeof key === "string" && key === "/feed" ? new Response("<main>Hacx</main>", { headers: { "Content-Type": "text/html" } }) : undefined });
  let response!: Promise<Response>;
  handlers.get("fetch")!({ request: { url: "https://hacx.test/feed?post=123", method: "GET", cache: "default", mode: "navigate" },
    respondWith: (value: Promise<Response>) => { response = value; } });
  assert.equal((await response).headers.get("content-type"), "text/html");
  assert.match(await (await response).text(), /Hacx/);
});

test("private notification endpoints bypass offline caching and no-store responses stay out", async () => {
  const { handlers, writes } = worker({}, Response.json({}, { headers: { "Cache-Control": "no-store" } }));
  for (const path of ["/api/notifications?owner=alice", "/api/hn?action=notifications&name=alice", "/api/account", "/api/account/publish", "/api/account/push?owner=alice", "/api/push/dispatch", "/api/social?owner=alice", "/api/hn?action=item&id=1&refresh=1"]) {
    handlers.get("fetch")!({ request: new Request("https://hacx.test" + path),
      respondWith: () => assert.fail("Personal replies must bypass the public cache") });
  }
  let result!: Promise<Response>;
  handlers.get("fetch")!({ request: new Request("https://hacx.test/api/hn?feed=top"),
    respondWith: (value: Promise<Response>) => { result = value; } });
  assert.equal((await result).status, 200);
  assert.equal(writes(), 0);
});

test("private responses and session cookies never enter the public cache", async () => {
  for (const [name, value] of [["Cache-Control", "private"], ["Set-Cookie", "test=session; HttpOnly"]]) {
    const { handlers, writes } = worker({}, Response.json({}, { headers: { [name]: value } }));
    let response!: Promise<Response>;
    handlers.get("fetch")!({ request: new Request("https://hacx.test/api/hn?feed=top"),
      respondWith: (value: Promise<Response>) => { response = value; },
      waitUntil: () => assert.fail("Private responses cannot start a cache write") });
    assert.equal((await response).status, 200);
    assert.equal(writes(), 0);
  }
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
    notification: { close() {}, data: { url: "/feed?post=123" } },
    waitUntil: (value: Promise<void>) => { done = value; },
  });
  await done;
  assert.deepEqual(calls, ["focus", "https://hacx.test/feed?post=123"]);
});

test("older app windows receive a navigation fallback and external destinations stay same-origin", async () => {
  let destination = "";
  const { handlers } = worker({ matchAll: async () => [{
    url: "https://hacx.test/feed", focus: async () => {}, postMessage() {},
    navigate: async (url: string) => { destination = url; },
  }] });
  let done!: Promise<void>;
  handlers.get("notificationclick")!({
    notification: { close() {}, data: { url: "https://evil.example/" } },
    waitUntil: (value: Promise<void>) => { done = value; },
  });
  await done;
  assert.equal(destination, "https://hacx.test/feed");
});

const push = { title: "eve replied to you", body: "A reply", owner: "alice", device: "a".repeat(64),
  registered: 1000, url: "/feed?post=123", tag: "hacx-reply-123" };
const pushState = { owner: "alice", device: push.device, registered: 1000, enabled: true };
async function pushed(instance: ReturnType<typeof worker>, data: unknown) {
  let done = Promise.resolve();
  instance.handlers.get("push")!({ data: { json: () => data }, waitUntil: (p: Promise<void>) => { done = p; } });
  await done;
}

test("push verifies current session and registration, then displays a stable non-renotifying tag", async () => {
  let shown = 0, marked = 0;
  const instance = worker({}, undefined, {
    pushState: async () => pushState,
    fetch: async (url, init) => {
      assert.equal(url, "/api/account/push?owner=alice"); assert.equal(init?.credentials, "same-origin");
      assert.equal(init?.cache, "no-store"); assert.equal(init?.redirect, "error"); assert.ok(init?.signal);
      return Response.json({ device: push.device, registered: 1000 });
    },
    showNotification: async (title, options) => {
      const value = options as NotificationOptions & { renotify?: boolean };
      shown++; assert.equal(title, push.title); assert.equal(value.body, push.body);
      assert.equal(value.tag, push.tag); assert.equal(value.renotify, false); assert.equal(value.data.owner, "alice");
    },
    seenPush: async key => { assert.equal(key, "reply:alice:123"); return false; },
    markPushSeen: async key => { assert.equal(key, "reply:alice:123"); marked++; },
  });
  await pushed(instance, push); assert.equal(shown, 1); assert.equal(marked, 1);
});

test("a shared foreground receipt suppresses the background notification, and legacy /?post= pushes still validate", async () => {
  let shown = 0, checked = "";
  const instance = worker({}, undefined, { pushState: async () => pushState,
    seenPush: async key => { checked = key; return true; },
    fetch: async () => assert.fail("A seen reply must not verify or display"),
    showNotification: async () => { shown++; } });
  await pushed(instance, push);
  assert.equal(checked, "reply:alice:123");
  assert.equal(shown, 0);

  let legacyShown = 0;
  const legacy = worker({}, Response.json({ device: push.device, registered: 1000 }), {
    pushState: async () => pushState, seenPush: async () => false, showNotification: async () => { legacyShown++; },
  });
  await pushed(legacy, { ...push, url: "/?post=123" });
  assert.equal(legacyShown, 1);
});

test("worker acquires the origin-wide foreground lock before checking and displaying", async () => {
  const order: string[] = [];
  const instance = worker({}, undefined, {
    locks: { request: async (name, callback) => { order.push(`lock:${name}`); await callback(); } },
    pushState: async () => pushState,
    seenPush: async key => { order.push(`seen:${key}`); return false; },
    fetch: async () => { order.push("verify"); return Response.json({ device: push.device, registered: 1000 }); },
    showNotification: async () => { order.push("display"); },
    markPushSeen: async key => { order.push(`mark:${key}`); },
  });
  await pushed(instance, push);
  assert.deepEqual(order, ["lock:hacx-push-device", "seen:reply:alice:123", "verify", "display", "mark:reply:alice:123"]);
});

test("concurrent duplicate pushes are serialized and remembered after display", async () => {
  let seen = false, shown = 0;
  const instance = worker({}, Response.json({ device: push.device, registered: 1000 }), {
    pushState: async () => pushState, seenPush: async () => seen,
    markPushSeen: async () => { seen = true; }, showNotification: async () => { shown++; },
  });
  await Promise.all([pushed(instance, push), pushed(instance, push)]);
  assert.equal(shown, 1);
});

test("disabled, changed and unverifiable ownership never displays reply content", async () => {
  for (const storage of [
    { pushState: async () => null },
    { pushState: async () => ({ ...pushState, enabled: false }) },
    { pushState: async () => ({ ...pushState, owner: "bob" }) },
    { pushState: async () => ({ ...pushState, registered: 2000 }) },
    { pushState: async () => { throw new Error("Storage denied"); } },
    { pushState: async () => pushState, fetch: async () => new Response("", { status: 401 }) },
    { pushState: async () => pushState, fetch: async () => Response.json({ device: "b".repeat(64), registered: 1000 }) },
    { pushState: async () => pushState, fetch: async () => Response.json({ device: push.device, registered: 2000 }) },
    { pushState: async () => pushState, fetch: async () => { throw new Error("Offline"); } },
  ]) await pushed(worker({}, undefined, { ...storage, showNotification: async () => assert.fail("Stale ownership cannot display content") }), push);
});

test("logout during account verification prevents display and invalid payloads never reach the network", async () => {
  let reads = 0;
  await pushed(worker({}, Response.json({ device: push.device, registered: 1000 }), {
    pushState: async () => ++reads === 1 ? pushState : { ...pushState, enabled: false },
    showNotification: async () => assert.fail("Logout must prevent display"),
  }), push);
  for (const data of [null, {}, { title: "Legacy push" }, { ...push, url: "https://evil.example/" },
    { ...push, tag: "other" }, { ...push, url: "/?post=9007199254740992", tag: "hacx-reply-9007199254740992" }])
    await pushed(worker({}, undefined, { fetch: async () => assert.fail("Invalid push cannot fetch"),
      showNotification: async () => assert.fail("Invalid push cannot display") }), data);
});

test("failed notification display does not mark a reply as delivered", async () => {
  let shown = 0, marked = 0;
  const instance = worker({}, undefined, {
    pushState: async () => pushState, showNotification: async () => { if (++shown === 1) throw new Error("Permission changed"); },
    fetch: async () => Response.json({ device: push.device, registered: 1000 }),
    markPushSeen: async () => { marked++; },
  });
  await pushed(instance, push); assert.equal(marked, 0);
  await pushed(instance, push); assert.equal(shown, 2); assert.equal(marked, 1);
});

test("service worker advertises the guarded push protocol", () => {
  const instance = worker(); let version = 0;
  instance.handlers.get("message")!({ data: { type: "hacx-push-capabilities" }, ports: [{ postMessage: (data: { version: number }) => { version = data.version; } }] });
  assert.equal(version, 2);
});

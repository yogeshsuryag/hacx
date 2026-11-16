import { test } from "node:test";
import assert from "node:assert/strict";
import { queueSync, saveLocal, savedSearchEntry, stored, syncAccount } from "../lib/client.ts";
import type { Saved } from "../lib/client.ts";

type Descriptor = PropertyDescriptor | undefined;

test("account sync preserves remote deletions of cached bookmarks", async () => {
  await withFixture(async (server, requests) => {
    const user = username();
    const removed = entry("bookmark", "1");
    server.set(user, []);
    saveLocal(`hacx-library-${user}`, [removed]);
    const result = await syncAccount(user);
    assert.deepEqual(result.saved, []);
    assert.deepEqual(requests.filter((r) => r.method === "POST"), []);
    assert.deepEqual(stored(`hacx-library-${user}`, []), []);
  });
});

test("queued local removals flush before the account snapshot", async () => {
  await withFixture(async (server, requests) => {
    const user = username();
    const removed = entry("bookmark", "2");
    server.set(user, [removed]);
    queueSync(user, { remove: true, kind: removed.kind, target: removed.target });
    const result = await syncAccount(user);
    assert.deepEqual(result.saved, []);
    assert.equal(requests.filter((r) => r.method === "POST").length, 1);
    assert.deepEqual(server.get(user), []);
  });
});

test("guest entries import once without overwriting remote data", async () => {
  await withFixture(async (server, requests) => {
    const user = username();
    const existing = entry("bookmark", "3", { title: "remote" });
    const guest = entry("bookmark", "3", { title: "guest" });
    const added = entry("read", "4");
    server.set(user, [existing]);
    saveLocal("hacx-library-guest", [guest, added]);
    await syncAccount(user, true);
    assert.deepEqual(server.get(user), [existing, added]);
    assert.deepEqual(stored("hacx-library-guest", []), []);
    assert.equal(requests.filter((r) => r.method === "POST").length, 1);
    server.set(user, []);
    const later = await syncAccount(user, true);
    assert.deepEqual(later.saved, []);
    assert.deepEqual(stored("hacx-library-guest", []), []);
    assert.equal(requests.filter((r) => r.method === "POST").length, 1);
  });
});

test("a mutation during GET causes a fresh snapshot", async () => {
  await withFixture(async (server, requests) => {
    const user = username();
    const original = entry("bookmark", "5");
    const mutation = entry("bookmark", "6");
    server.set(user, [original]);
    let queued = false;
    server.onGet = () => {
      if (!queued) {
        queued = true;
        queueSync(user, { kind: mutation.kind, target: mutation.target, data: mutation.data });
      }
    };
    const refreshed = await syncAccount(user);
    assert.deepEqual(refreshed.saved, [original, mutation]);
    assert.equal(requests.filter((r) => r.method === "GET").length, 2);
  });
});

test("failed guest import retains unconfirmed entries and acknowledged cache", async () => {
  await withFixture(async (server, requests) => {
    const user = username();
    const acknowledged = entry("bookmark", "7");
    const failed = entry("bookmark", "8");
    server.set(user, []);
    saveLocal("hacx-library-guest", [acknowledged, failed]);
    server.failTarget = failed.target;
    await assert.rejects(syncAccount(user, true), /simulated failure/);
    assert.deepEqual(stored(`hacx-library-${user}`, []), [acknowledged]);
    assert.deepEqual(stored("hacx-library-guest", []), [failed]);
    assert.deepEqual(server.get(user), [acknowledged]);
    assert.equal(requests.filter((r) => r.method === "POST").length, 2);
    server.failTarget = undefined;
    const resumed = await syncAccount(user);
    assert.deepEqual(resumed.saved, [acknowledged, failed]);
    assert.deepEqual(stored("hacx-library-guest", []), []);
    assert.equal(requests.filter((r) => r.method === "POST" && r.body?.target === acknowledged.target).length, 1);
  });
});

test("savedSearchEntry normalizes a query into a saved search", () => {
  const saved = savedSearchEntry("  web sockets  ");
  assert.equal(saved?.kind, "search");
  assert.equal(saved?.target, "web sockets");
  assert.deepEqual(saved?.data, { query: "web sockets" });
  assert.equal(savedSearchEntry("   "), null);
});

test("saved searches sync through the offline queue like bookmarks", async () => {
  await withFixture(async (server, requests) => {
    const user = username();
    const query = "rust lang";
    server.set(user, []);
    queueSync(user, { kind: "search", target: query, data: { query } });
    const result = await syncAccount(user);
    assert.deepEqual(result.saved, [entry("search", query, { query })]);
    assert.equal(requests.filter((r) => r.method === "POST").length, 1);
    assert.deepEqual(server.get(user), [entry("search", query, { query })]);
  });
});

test("queued saved-search removals flush before the account snapshot", async () => {
  await withFixture(async (server, requests) => {
    const user = username();
    const saved = entry("search", "graphql", { query: "graphql" });
    server.set(user, [saved]);
    saveLocal(`hacx-library-${user}`, [saved]);
    queueSync(user, { remove: true, kind: saved.kind, target: saved.target });
    const result = await syncAccount(user);
    assert.deepEqual(result.saved, []);
    assert.equal(requests.filter((r) => r.method === "POST").length, 1);
    assert.deepEqual(server.get(user), []);
    assert.deepEqual(stored(`hacx-library-${user}`, []), []);
  });
});

test("guest saved searches import once alongside remote searches", async () => {
  await withFixture(async (server, requests) => {
    const user = username();
    const remote = entry("search", "remote query", { query: "remote query" });
    const guest = entry("search", "guest query", { query: "guest query" });
    server.set(user, [remote]);
    saveLocal("hacx-library-guest", [guest]);
    const result = await syncAccount(user, true);
    assert.deepEqual(result.saved, [remote, guest]);
    assert.deepEqual(server.get(user), [remote, guest]);
    assert.deepEqual(stored("hacx-library-guest", []), []);
    assert.equal(requests.filter((r) => r.method === "POST").length, 1);
  });
});

test("an offline queue cannot be overwritten by a remote snapshot", async () => {
  await withFixture(async (_server, requests) => {
    const user = username();
    const cached = entry("bookmark", "9");
    saveLocal(`hacx-library-${user}`, [cached]);
    queueSync(user, { kind: cached.kind, target: cached.target, remove: true });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: false } });
    await assert.rejects(syncAccount(user), /Connect to the internet/);
    assert.deepEqual(stored(`hacx-library-${user}`, []), [cached]);
    assert.equal(requests.length, 0);
  });
});

type Request = { url: string; method: string; body?: Record<string, unknown> };
function username() { return `account-sync-${crypto.randomUUID()}`; }
function entry(kind: string, target: string, data: unknown = { target }) : Saved {
  return { kind, target, data, created: 1 };
}

async function withFixture(run: (server: Server, requests: Request[]) => Promise<void>) {
  const descriptors = new Map<PropertyKey, Descriptor>();
  for (const key of ["localStorage", "navigator"]) descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  const originalFetch = globalThis.fetch;
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
    clear: () => storage.clear(),
  } });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
  const server: Server = { entries: new Map(), onGet: () => {}, failTarget: undefined,
    set(user, saved) { this.entries.set(user, saved.map((e) => ({ ...e }))); },
    get(user) { return (this.entries.get(user) ?? []).map((e) => ({ ...e })); },
  };
  const requests: Request[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input), method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    requests.push({ url, method, body });
    if (method === "GET") {
      const user = new URL(url, "http://local").searchParams.get("owner");
      assert.ok(user, "Private reads must name the expected owner");
      server.onGet();
      return Response.json({ saved: server.get(user), preferences: {} });
    }
    const owner = String(body?.owner), target = String(body?.target);
    if (target === server.failTarget) return Response.json({ error: "simulated failure" }, { status: 500 });
    const current = server.get(owner);
    const index = current.findIndex((e) => e.kind === body?.kind && e.target === body?.target);
    if (body?.remove) { if (index >= 0) current.splice(index, 1); }
    else {
      const saved = { kind: String(body?.kind), target, data: body?.data, created: 1 };
      if (index >= 0) current[index] = saved;
      else current.push(saved);
    }
    server.entries.set(owner, current);
    return Response.json({ ok: true });
  };
  try { await run(server, requests); }
  finally {
    globalThis.fetch = originalFetch;
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

type Server = {
  entries: Map<string, Saved[]>;
  onGet: () => void;
  failTarget: string | undefined;
  set(user: string, saved: Saved[]): void;
  get(user: string): Saved[];
};

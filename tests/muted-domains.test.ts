import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  getMutedDomainsSnapshot,
  getServerMutedDomainsSnapshot,
  isDomainMuted,
  muteDomain,
  mutedDomainsStorageKey,
  mutedHost,
  normalizeMutedDomain,
  resetMutedDomainsCache,
  subscribeMutedDomains,
  unmuteDomain,
} from "../lib/muted-domains.ts";

type MockStorage = {
  storage: Storage;
  data: Map<string, string>;
  counts: { getItem: number; setItem: number; removeItem: number };
};

function createMockStorage(): MockStorage {
  const data = new Map<string, string>();
  const counts = { getItem: 0, setItem: 0, removeItem: 0 };
  const storage = {
    get length() { return data.size; },
    clear() { data.clear(); },
    key(index: number) { return [...data.keys()][index] ?? null; },
    getItem(key: string) {
      counts.getItem++;
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      counts.setItem++;
      data.set(key, String(value));
    },
    removeItem(key: string) {
      counts.removeItem++;
      data.delete(key);
    },
  } as Storage;
  return { storage, data, counts };
}

const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");

let mock: MockStorage;

beforeEach(() => {
  mock = createMockStorage();
  Object.defineProperty(globalThis, "localStorage", { value: mock.storage, configurable: true, writable: true });
  resetMutedDomainsCache();
});

afterEach(() => {
  resetMutedDomainsCache();
  if (originalLocalStorage) {
    Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
  } else {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
  if (originalWindow) {
    Object.defineProperty(globalThis, "window", originalWindow);
  } else {
    delete (globalThis as { window?: unknown }).window;
  }
});

test("normalizes exact hosts from URLs and rejects non-http inputs", () => {
  assert.equal(mutedHost("  https://WWW.Example.COM:8080/path?a=1#frag  "), "example.com");
  assert.equal(mutedHost("http://example.com./news"), "example.com");
  assert.equal(mutedHost("https://blog.example.com/post"), "blog.example.com");
  assert.equal(mutedHost("https://user:pass@www.sub.example.com/x"), "sub.example.com");
  assert.equal(mutedHost("https://www.www.example.com/"), "www.example.com");
  assert.equal(mutedHost("javascript:alert(1)"), "");
  assert.equal(mutedHost("mailto:a@example.com"), "");
  assert.equal(mutedHost("ftp://example.com/file"), "");
  assert.equal(mutedHost("not-a-url"), "");
  assert.equal(mutedHost("https://www./"), "");
  assert.equal(mutedHost(undefined), "");

  assert.equal(normalizeMutedDomain("WWW.Example.COM."), "example.com");
  assert.equal(normalizeMutedDomain("https://www.example.com/a"), "example.com");
  assert.equal(normalizeMutedDomain("blog.example.com:3000"), "blog.example.com");
  assert.equal(normalizeMutedDomain("bad host"), "");
  assert.equal(normalizeMutedDomain("mailto:a@example.com"), "");
});

test("matches exact hosts only and never subdomains or parents", () => {
  assert.equal(muteDomain("https://www.Example.com/story"), true);
  assert.equal(isDomainMuted("http://example.com/other"), true);
  assert.equal(isDomainMuted("https://example.com:443/"), true);
  assert.equal(isDomainMuted("https://www.example.com./post"), true);
  assert.equal(isDomainMuted("https://blog.example.com/post"), false);
  assert.equal(isDomainMuted("https://example.org/"), false);
  assert.equal(isDomainMuted(undefined), false);

  assert.equal(muteDomain("https://blog.example.com/a"), true);
  assert.equal(isDomainMuted("https://blog.example.com/b"), true);
  assert.equal(isDomainMuted("https://docs.example.com/b"), false);
  assert.deepEqual(getMutedDomainsSnapshot(), ["blog.example.com", "example.com"]);
});

test("mute is idempotent and unmute enables undo round-trip", () => {
  assert.equal(muteDomain("javascript:alert(1)"), false);
  assert.equal(muteDomain("https://news.site/1"), true);
  assert.equal(muteDomain("http://www.news.site/2"), false);
  assert.deepEqual(getMutedDomainsSnapshot(), ["news.site"]);

  unmuteDomain("WWW.NEWS.SITE.");
  assert.deepEqual(getMutedDomainsSnapshot(), []);
  assert.equal(mock.data.has(mutedDomainsStorageKey()), false);

  assert.equal(muteDomain("https://news.site/"), true);
  assert.deepEqual(getMutedDomainsSnapshot(), ["news.site"]);
});

test("scopes muted domains separately for guest and normalized owners", () => {
  assert.notEqual(mutedDomainsStorageKey(), mutedDomainsStorageKey("guest"));
  assert.equal(mutedDomainsStorageKey(" Alice "), mutedDomainsStorageKey("alice"));

  muteDomain("https://guest-only.example/", undefined);
  muteDomain("https://user-guest.example/", "guest");
  muteDomain("https://alice.example/", " Alice ");
  muteDomain("https://bob.example/", "bob");

  assert.equal(isDomainMuted("https://guest-only.example/a"), true);
  assert.equal(isDomainMuted("https://user-guest.example/a"), false);
  assert.equal(isDomainMuted("https://user-guest.example/a", "guest"), true);
  assert.equal(isDomainMuted("https://alice.example/a", "alice"), true);
  assert.equal(isDomainMuted("https://alice.example/a", "bob"), false);
  assert.equal(isDomainMuted("https://bob.example/a", "alice"), false);
});

test("performs at most one storage read per scope across many story checks", () => {
  mock.data.set(mutedDomainsStorageKey("alice"), JSON.stringify(["www.One.com", "one.com", "two.com"]));
  for (let i = 0; i < 500; i++) {
    isDomainMuted(`https://story-${i}.example/post`, "alice");
  }
  assert.equal(mock.counts.getItem, 1);

  assert.equal(muteDomain("https://three.com/x", "alice"), true);
  unmuteDomain("two.com", "alice");
  for (let i = 0; i < 100; i++) {
    isDomainMuted("https://one.com/post", "alice");
  }
  assert.equal(mock.counts.getItem, 1);
  assert.deepEqual(getMutedDomainsSnapshot("alice"), ["one.com", "three.com"]);
});

test("keeps snapshot reference stable and server snapshot empty", () => {
  const server = getServerMutedDomainsSnapshot();
  assert.deepEqual(server, []);
  assert.equal(Object.isFrozen(server), true);

  const s1 = getMutedDomainsSnapshot("reader");
  const s2 = getMutedDomainsSnapshot("reader");
  assert.equal(s1, s2);

  muteDomain("https://a.example/", "reader");
  const s3 = getMutedDomainsSnapshot("reader");
  const s4 = getMutedDomainsSnapshot("reader");
  assert.notEqual(s3, s1);
  assert.equal(s3, s4);
  assert.equal(Object.isFrozen(s3), true);
});

test("handles corrupt JSON and failing storage safely", () => {
  mock.data.set(mutedDomainsStorageKey("bad"), "{not-json");
  assert.deepEqual(getMutedDomainsSnapshot("bad"), []);

  mock.data.set(mutedDomainsStorageKey("nonarray"), JSON.stringify({ a: 1 }));
  assert.deepEqual(getMutedDomainsSnapshot("nonarray"), []);

  mock.data.set(mutedDomainsStorageKey("mixed"), JSON.stringify([null, 42, "javascript:x", "WWW.Keep.com.", "keep.com"]));
  assert.deepEqual(getMutedDomainsSnapshot("mixed"), ["keep.com"]);

  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem() { throw new Error("denied"); },
      setItem() { throw new Error("quota"); },
      removeItem() { throw new Error("denied"); },
    },
  });
  resetMutedDomainsCache();
  assert.deepEqual(getMutedDomainsSnapshot("err"), []);
  assert.equal(muteDomain("https://ok.example/", "err"), true);
  assert.equal(isDomainMuted("https://ok.example/post", "err"), true);
  unmuteDomain("ok.example", "err");
  assert.deepEqual(getMutedDomainsSnapshot("err"), []);
});

test("notifies only matching scope subscribers and syncs across storage events", () => {
  const handlers = new Map<string, Set<(event: StorageEvent) => void>>();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      addEventListener(type: string, fn: (event: StorageEvent) => void) {
        let set = handlers.get(type);
        if (!set) handlers.set(type, set = new Set());
        set.add(fn);
      },
      removeEventListener(type: string, fn: (event: StorageEvent) => void) {
        handlers.get(type)?.delete(fn);
      },
    },
  });

  let aliceCalls = 0;
  let bobCalls = 0;
  const unsubAlice = subscribeMutedDomains("alice", () => aliceCalls++);
  const unsubBob = subscribeMutedDomains("bob", () => bobCalls++);

  muteDomain("https://a.example/", "alice");
  assert.equal(aliceCalls, 1);
  assert.equal(bobCalls, 0);

  const storageHandlers = handlers.get("storage");
  assert.equal(storageHandlers?.size, 1);

  for (const fn of storageHandlers ?? []) {
    fn({ key: mutedDomainsStorageKey("bob"), newValue: JSON.stringify(["b.example"]) } as StorageEvent);
    fn({ key: "unrelated-key", newValue: "1" } as StorageEvent);
  }
  assert.equal(aliceCalls, 1);
  assert.equal(bobCalls, 1);
  assert.deepEqual(getMutedDomainsSnapshot("bob"), ["b.example"]);

  unsubAlice();
  unsubBob();
  assert.equal(handlers.get("storage")?.size ?? 0, 0);
});

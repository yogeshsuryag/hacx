import test from "node:test";
import assert from "node:assert/strict";
import {
  clearOfflineArticles, formatOfflineBytes, getOfflineArticle, isArticleSavedOffline,
  listOfflineArticles, OFFLINE_MAX_ARTICLE_BYTES, OFFLINE_MAX_ARTICLES, OFFLINE_READING_KEY,
  offlineStorageUsage, removeOfflineArticle, saveOfflineArticle, type StorageLike,
} from "../lib/offline-reading.ts";
import type { ArticleData } from "../lib/link-preview.ts";

function memoryStorage(failWrites = false): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { if (failWrites) throw new Error("QuotaExceededError"); data.set(key, value); },
  };
}

const sample = (overrides: Partial<ArticleData> = {}): ArticleData => ({
  title: "A public article", author: "Ada", content: "<p>Readable extracted article body.</p>",
  url: "https://example.com/post", site: "example.com", words: 440, image: "https://example.com/a.jpg", ...overrides,
});

test("saves, retrieves, updates in place, and strips credentials or extra fields", () => {
  const storage = memoryStorage();
  const dirty = { ...sample(), token: "secret", cookie: "sid=1", owner: "alice", password: "pw" } as ArticleData;
  assert.equal(saveOfflineArticle(101, dirty, storage, 1000).ok, true);
  assert.equal(isArticleSavedOffline(101, storage), true);
  assert.doesNotMatch(storage.data.get(OFFLINE_READING_KEY) || "", /secret|sid=1|alice|password|token|cookie/);
  saveOfflineArticle(102, sample({ title: "Newer" }), storage, 2000);
  saveOfflineArticle(101, sample({ title: "Updated" }), storage, 3000);
  assert.deepEqual(listOfflineArticles(storage).map(item => item.id), [101, 102]);
  assert.equal(getOfflineArticle(101, storage)?.title, "Updated");
  assert.equal(removeOfflineArticle(101, storage), true);
  assert.equal(removeOfflineArticle(101, storage), false);
  clearOfflineArticles(storage);
  assert.equal(listOfflineArticles(storage).length, 0);
});

test("rejects private URLs, unsafe HTML, empty content, invalid ids, and oversize entries", () => {
  const storage = memoryStorage();
  for (const [id, overrides] of [
    [0, {}], [1, { url: "http://127.0.0.1/private" }], [2, { url: "https://user:pass@example.com/a" }],
    [3, { url: "https://hacx.example/api/account/profile" }], [4, { content: "  " }],
    [5, { content: "<p>hi</p><script>alert(1)</script>" }], [6, { content: `<p>${"a".repeat(OFFLINE_MAX_ARTICLE_BYTES)}</p>` }],
  ] as [number, Partial<ArticleData>][]) {
    assert.equal(saveOfflineArticle(id, sample(overrides), storage).ok, false);
  }
  assert.equal(listOfflineArticles(storage).length, 0);
  assert.equal(saveOfflineArticle(7, sample({ content: "<pre><code>&lt;script&gt;x&lt;/script&gt;</code></pre>" }), storage).ok, true);
});

test("evicts by count and total byte cap, and survives corrupt or full storage", () => {
  const storage = memoryStorage();
  for (let i = 1; i <= OFFLINE_MAX_ARTICLES + 2; i++) {
    const res = saveOfflineArticle(i, sample({ title: `Item ${i}` }), storage, i * 10);
    assert.equal(res.ok, true);
    if (res.ok && i > OFFLINE_MAX_ARTICLES) assert.deepEqual(res.evicted, [i - OFFLINE_MAX_ARTICLES]);
  }
  const items = listOfflineArticles(storage);
  assert.equal(items.length, OFFLINE_MAX_ARTICLES);
  assert.equal(offlineStorageUsage(items).count, OFFLINE_MAX_ARTICLES);
  const byBytes = memoryStorage();
  const large = sample({ content: `<p>${"x".repeat(160_000)}</p>` });
  for (let i = 1; i <= 11; i++) saveOfflineArticle(i, large, byBytes, i * 10);
  assert.equal(listOfflineArticles(byBytes).length < 11, true);
  assert.equal(formatOfflineBytes(0), "0 KB");
  assert.equal(formatOfflineBytes(2048), "2 KB");
  storage.data.set(OFFLINE_READING_KEY, "{broken");
  assert.deepEqual(listOfflineArticles(storage), []);
  assert.equal(saveOfflineArticle(9, sample(), memoryStorage(true)).ok, false);
  assert.deepEqual(listOfflineArticles(undefined), []);
});

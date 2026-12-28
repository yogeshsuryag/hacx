import test from "node:test";
import assert from "node:assert/strict";
import {
  clearOfflineArticles, formatOfflineBytes, getOfflineArticle, isArticleSavedOffline,
  listOfflineArticles, OFFLINE_MAX_ARTICLE_BYTES, OFFLINE_MAX_ARTICLES, OFFLINE_READING_KEY,
  offlineStorageUsage, removeOfflineArticle, saveOfflineArticle, utf8Bytes, type StorageLike,
} from "../lib/offline-reading.ts";
import type { ArticleData } from "../lib/link-preview.ts";

function memoryStorage(options: { fail?: Error; maxBytes?: number } = {}): StorageLike & { data: Map<string, string>; removed: string[] } {
  const data = new Map<string, string>();
  const removed: string[] = [];
  return {
    data,
    removed,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => {
      if (options.fail) throw options.fail;
      if (options.maxBytes !== undefined && utf8Bytes(value) > options.maxBytes) {
        const err = new Error("QuotaExceededError");
        err.name = "QuotaExceededError";
        throw err;
      }
      data.set(key, value);
    },
    removeItem: key => {
      if (options.fail) throw options.fail;
      removed.push(key);
      data.delete(key);
    },
  };
}

const sample = (overrides: Partial<ArticleData> = {}): ArticleData => ({
  title: "A public article", author: "Ada", content: "<p>Readable extracted article body.</p>",
  url: "https://example.com/post", site: "example.com", words: 440, image: "https://example.com/a.jpg", ...overrides,
});

test("saves, retrieves, updates in place, and strips credentials, control chars, or extra fields", () => {
  const storage = memoryStorage();
  const dirty = {
    ...sample({ title: "Public\u0000Title", author: "Ada\nLovelace" }),
    token: "secret", cookie: "sid=1", owner: "alice", password: "pw",
  } as ArticleData;
  assert.equal(saveOfflineArticle(101, dirty, storage, 1000).ok, true);
  assert.equal(isArticleSavedOffline(101, storage), true);
  assert.doesNotMatch(storage.data.get(OFFLINE_READING_KEY) || "", /secret|sid=1|alice|password|token|cookie/);
  assert.equal(getOfflineArticle(101, storage)?.title, "Public Title");
  assert.equal(getOfflineArticle(101, storage)?.author, "Ada Lovelace");
  saveOfflineArticle(102, sample({ title: "Newer" }), storage, 2000);
  saveOfflineArticle(101, sample({ title: "Updated" }), storage, 3000);
  assert.deepEqual(listOfflineArticles(storage).map(item => item.id), [101, 102]);
  assert.equal(getOfflineArticle(101, storage)?.title, "Updated");
  const raw = JSON.parse(storage.data.get(OFFLINE_READING_KEY) || "{}") as { entries: Record<string, unknown>[] };
  raw.entries[0].token = "injected";
  storage.data.set(OFFLINE_READING_KEY, JSON.stringify(raw));
  assert.equal("token" in (getOfflineArticle(101, storage) || {}), false);
  const entry = getOfflineArticle(101, storage)!;
  assert.equal(entry.bytes, utf8Bytes(JSON.stringify(entry)));
  assert.equal(removeOfflineArticle(101, storage), true);
  assert.equal(removeOfflineArticle(101, storage), false);
  assert.equal(removeOfflineArticle(102, storage), true);
  assert.equal(storage.data.has(OFFLINE_READING_KEY), false);
  saveOfflineArticle(103, sample(), storage, 4000);
  assert.equal(clearOfflineArticles(storage), true);
  assert.equal(storage.data.has(OFFLINE_READING_KEY), false);
  assert.equal(listOfflineArticles(storage).length, 0);
});

test("rejects private URLs, sensitive params/hashes, unsafe HTML, invalid ids, and oversize entries", () => {
  const storage = memoryStorage();
  for (const [id, overrides] of [
    [0, {}], [1, { url: "http://127.0.0.1/private" }], [2, { url: "https://user:pass@example.com/a" }],
    [3, { url: "https://hacx.example/api/account/profile" }], [4, { url: "http://localhost./secret" }],
    [5, { url: "https://hacx.example/api/notes/123" }], [6, { url: "https://hacx.example/feed?action=notifications" }],
    [7, { url: "https://example.com/doc?access_token=abc" }], [8, { url: "https://example.com/doc#id_token=xyz" }],
    [9, { content: "  " }], [10, { content: "<p>hi</p><script>alert(1)</script>" }],
    [11, { content: "<img/onerror=alert(1) src=https://example.com/a.jpg>" }],
    [12, { content: '<a href="&#106;avascript:alert(1)">x</a>' }],
    [13, { content: "<iframe srcdoc='<p>x</p>'></iframe>" }],
    [14, { content: "<input type='password' name='pw'>" }],
    [15, { content: "<link rel='stylesheet' href='https://example.com/a.css'>" }],
    [16, { content: `<p>${"a".repeat(OFFLINE_MAX_ARTICLE_BYTES)}</p>` }],
  ] as [number, Partial<ArticleData>][]) {
    assert.equal(saveOfflineArticle(id, sample(overrides), storage).ok, false);
  }
  assert.equal(listOfflineArticles(storage).length, 0);
  assert.equal(saveOfflineArticle(17, sample({ url: "https://example.com/post#section-2", content: "<pre><code>&lt;script&gt;x&lt;/script&gt;</code></pre>" }), storage).ok, true);
});

test("enforces strict parser-backed HTML allowlist, URL schemes, and canonical rebuild on save and load", () => {
  const storage = memoryStorage();
  const rejected: string[] = [
    '<a href="java&#x09;script&colon;alert(1)">x</a>',
    '<a href="data:text/html,<p>x</p>">x</a>',
    '<a href="vbscript:msgbox(1)">x</a>',
    '<a href="file:///etc/passwd">x</a>',
    '<a href="blob:https://example.com/id">x</a>',
    '<a href="mailto:reader@example.com">x</a>',
    '<a href="/relative/path">x</a>',
    '<a href="http://127.0.0.1/secret">x</a>',
    '<a href="https://user:pass@example.com/">x</a>',
    '<a href="https://example.com/" title=">" onclick="alert(1)">x</a>',
    '<a href="https://example.com/" rel="opener">x</a>',
    '<a>missing href</a>',
    '<img alt="missing src">',
    '<img src="data:image/svg+xml,<svg/>" alt="svg">',
    '<img src="http://169.254.169.254/meta" alt="lan">',
    '<img src="https://example.com/a.jpg" srcset="https://evil.example/b.jpg">',
    '<img src="https://example.com/a.jpg" loading="eager">',
    '<img src="https://example.com/a.jpg" referrerpolicy="unsafe-url">',
    '<p style="position:fixed">overlay</p>',
    '<div class="wrap"><p>div not allowed</p></div>',
    '<details open ontoggle="alert(1)"><summary>s</summary></details>',
    '<video src="https://example.com/v.mp4"></video>',
    '<svg><desc><img src="https://example.com/a.jpg"></desc></svg>',
    '<template><p>hidden</p></template>',
    '<p>ok</p><!-- comment -->',
    `${"<blockquote>".repeat(40)}<p>deep</p>${"</blockquote>".repeat(40)}`,
    '<a href="javascript:alert(1)" href="https://example.com/">dup</a>',
  ];
  for (let i = 0; i < rejected.length; i++) {
    assert.equal(saveOfflineArticle(500 + i, sample({ content: rejected[i] }), storage).ok, false, rejected[i]);
  }
  assert.equal(listOfflineArticles(storage).length, 0);

  const valid = [
    '<h2>Heading</h2>',
    '<p>Text with onclick="example" and 2 &lt; 3 &amp;&amp; 4 &gt; 1.</p>',
    '<blockquote><p>Quoted <a href="https://example.com/docs?token=abc&amp;v=1">link</a><br>line</p></blockquote>',
    '<ul><li><em>em</em> <strong>strong</strong> <b>b</b> <i>i</i></li></ul>',
    '<figure><img src="http://example.com/legacy.png" alt="A &quot;pic&quot; &amp; &gt;"><figcaption>Cap</figcaption></figure>',
    '<hr>',
  ].join("\n");
  const saved = saveOfflineArticle(700, sample({ content: valid }), storage, 5000);
  assert.equal(saved.ok, true);
  if (saved.ok) {
    assert.match(saved.entry.content, /<a href="https:\/\/example\.com\/docs\?token=abc&amp;v=1" rel="noopener noreferrer">link<\/a>/);
    assert.match(saved.entry.content, /<img src="http:\/\/example\.com\/legacy\.png" alt="A &quot;pic&quot; &amp; &gt;" loading="lazy" referrerpolicy="no-referrer">/);
    assert.match(saved.entry.content, /onclick="example"/);
    assert.equal(saved.entry.bytes, utf8Bytes(JSON.stringify(saved.entry)));
  }

  // Tampered entries already in storage fail closed on load, while valid entries survive and rebuild.
  const raw = JSON.parse(storage.data.get(OFFLINE_READING_KEY) || "{}") as { entries: Record<string, unknown>[] };
  raw.entries.push(
    { ...raw.entries[0], id: 701, content: '<p>ok</p><div style="position:fixed">bad</div>' },
    { ...raw.entries[0], id: 702, content: '<a href="java&Tab;script&colon;alert(1)">bad</a>' },
    { ...raw.entries[0], id: 703, content: '<img src="https://example.com/b.jpg" alt="ok">' },
  );
  storage.data.set(OFFLINE_READING_KEY, JSON.stringify(raw));
  assert.deepEqual(listOfflineArticles(storage).map(item => item.id), [700, 703]);
  assert.equal(
    getOfflineArticle(703, storage)?.content,
    '<img src="https://example.com/b.jpg" alt="ok" loading="lazy" referrerpolicy="no-referrer">',
  );
});

test("evicts by count, total byte cap, and device quota errors; preserves data on non-quota failures", () => {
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

  const tight = memoryStorage({ maxBytes: 600 });
  assert.equal(saveOfflineArticle(1, sample({ title: "First" }), tight, 10).ok, true);
  assert.equal(saveOfflineArticle(2, sample({ title: "Second" }), tight, 20).ok, true);
  const evictedOnQuota = saveOfflineArticle(3, sample({ title: "Third" }), tight, 30);
  assert.equal(evictedOnQuota.ok, true);
  if (evictedOnQuota.ok) assert.ok(evictedOnQuota.evicted.includes(1));

  const tooSmall = memoryStorage({ maxBytes: 100 });
  assert.equal(saveOfflineArticle(1, sample(), tooSmall, 10).ok, false);
  const quotaErr = new Error("QuotaExceededError");
  quotaErr.name = "QuotaExceededError";
  const denied = memoryStorage({ fail: new Error("SecurityError") });
  const deniedSave = saveOfflineArticle(9, sample(), denied);
  assert.equal(deniedSave.ok, false);
  if (!deniedSave.ok) assert.match(deniedSave.error, /unavailable/i);
  assert.equal(clearOfflineArticles(denied), false);
  const fullSave = saveOfflineArticle(9, sample(), memoryStorage({ fail: quotaErr }));
  assert.equal(fullSave.ok, false);
  if (!fullSave.ok) assert.match(fullSave.error, /full/i);

  assert.equal(formatOfflineBytes(0), "0 KB");
  assert.equal(formatOfflineBytes(2048), "2 KB");
  storage.data.set(OFFLINE_READING_KEY, "{broken");
  assert.deepEqual(listOfflineArticles(storage), []);
  assert.deepEqual(listOfflineArticles(undefined), []);
});

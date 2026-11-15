import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchArticle, safeReaderURL } from "../lib/reader.ts";

const html = `<!doctype html><html><head><title>Useful story</title></head><body><nav>Navigation stuff</nav><article><h1>A useful article</h1><p>${"Readable article text, with useful details. ".repeat(4)}</p><p>Another paragraph with enough readable text to pass extraction heuristics.</p><script>alert(1)</script><style>body{display:none}</style><p onclick="evil()">${"Unsafe attributes must not survive. ".repeat(2)}<a href="javascript:alert(1)">bad link</a><img src="https://images.example.test/a.jpg" onerror="evil()" alt="Photo"></p></article></body></html>`;
const response = (body: string, type = "text/html") => new Response(body, { headers: { "content-type": type } });

test("extracts readable article blocks and strips active content and attributes", async () => {
  const article = await fetchArticle("https://example.test/story", async () => response(html));
  assert.equal(article.title, "Useful story");
  assert.match(article.content, /Readable article text/);
  assert.doesNotMatch(article.content, /script|style|onclick|onerror|javascript:/i);
  assert.match(article.content, /<img src="https:\/\/images\.example\.test\/a.jpg"/);
});

test("malformed relative link and image URLs are dropped without failing the article", async () => {
  const article = await fetchArticle("https://example.test/story", async () => response(`<article><p>${"Readable article text, with useful details. ".repeat(2)}<a href="http://[">bad</a><img src="http://[" alt="bad"></p><p>${"Another paragraph with enough readable text to pass extraction heuristics. ".repeat(1)}</p></article>`));
  assert.match(article.content, /Readable article text/);
  assert.doesNotMatch(article.content, /<a|<img/);
});

test("empty/paywall content, non-HTML and oversized responses fail closed", async () => {
  await assert.rejects(fetchArticle("https://example.test/paywall", async () => response("<article><p>Subscribe to continue</p></article>")), /No readable/);
  await assert.rejects(fetchArticle("https://example.test/file", async () => response("binary", "application/pdf")), /not an HTML/);
  await assert.rejects(fetchArticle("https://example.test/large", async () => response("x".repeat(2 * 1024 * 1024 + 1))), /too large/);
});

test("blocks private destinations before fetching and after redirects", async () => {
  assert.equal(safeReaderURL("http://127.0.0.1/secret"), undefined);
  assert.equal(safeReaderURL("http://[::1]/secret"), undefined);
  assert.equal(safeReaderURL("http://[::ffff:7f00:1]/secret"), undefined);
  assert.equal(safeReaderURL("http://[fe90::1]/secret"), undefined);
  assert.equal(safeReaderURL("http://192.168.1.4/secret"), undefined);
  let calls = 0;
  await assert.rejects(fetchArticle("https://public.example.test/", async () => {
    calls++;
    return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } });
  }), /blocked address/);
  assert.equal(calls, 1);
});

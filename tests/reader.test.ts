import test from "node:test";
import assert from "node:assert/strict";
import { dropMatchingLeadingH1, fetchArticle, readBody, safeReaderURL, sanitizeArticle } from "../lib/reader.ts";

const html = `<!doctype html><html><head><title>Useful story</title></head><body><nav>Navigation stuff</nav><article><h1>A useful article</h1><p>${"Readable article text, with useful details. ".repeat(4)}</p><p>Another paragraph with enough readable text to pass extraction heuristics.</p><script>alert(1)</script><style>body{display:none}</style><p onclick="evil()">${"Unsafe attributes must not survive. ".repeat(2)}<a href="javascript:alert(1)">bad link</a><img src="https://images.example.org/a.jpg" onerror="evil()" alt="Photo"></p></article></body></html>`;
const response = (body: string, type = "text/html") => new Response(body, { headers: { "content-type": type } });

test("extracts readable article blocks and strips active content and attributes", async () => {
  const article = await fetchArticle("https://example.com/story", async () => response(html));
  assert.equal(article.title, "Useful story");
  assert.match(article.content, /Readable article text/);
  assert.doesNotMatch(article.content, /script|style|onclick|onerror|javascript:/i);
  assert.match(article.content, /<img src="https:\/\/images\.example\.org\/a.jpg"/);
});

test("malformed relative link and image URLs are dropped without failing the article", async () => {
  const article = await fetchArticle("https://example.com/story", async () => response(`<article><p>${"Readable article text, with useful details. ".repeat(2)}<a href="http://[">bad</a><img src="http://[" alt="bad"></p><p>${"Another paragraph with enough readable text to pass extraction heuristics. ".repeat(1)}</p></article>`));
  assert.match(article.content, /Readable article text/);
  assert.doesNotMatch(article.content, /<a|<img/);
});

test("empty/paywall content, non-HTML and oversized responses fail closed", async () => {
  await assert.rejects(fetchArticle("https://example.com/paywall", async () => response("<article><p>Subscribe to continue</p></article>")), /No readable/);
  await assert.rejects(fetchArticle("https://example.com/file", async () => response("binary", "application/pdf")), /not an HTML/);
  await assert.rejects(fetchArticle("https://example.com/large", async () => response("x".repeat(2 * 1024 * 1024 + 1))), /too large/);
});

test("blocks private, reserved and noncanonical address forms and disallowed URL features", async () => {
  for (const url of ["http://127.0.0.1/", "http://2130706433/", "http://0177.0.0.1/", "http://0x7f000001/", "http://127.1/", "http://10.0.0.1/", "http://192.0.2.1/", "http://198.51.100.1/", "http://[::]/", "http://[::1]/", "http://[::ffff:7f00:1]/", "http://[64:ff9b::7f00:1]/", "http://[fe90::1]/", "http://[fd00::1]/", "http://[2001:db8::1]/", "http://[2001:100::1]/", "http://[ff02::1]/", "http://localhost/", "http://a.local/", "http://a.internal/", "https://user:pass@example.com/", "https://example.com:8443/"]) assert.equal(safeReaderURL(url), undefined, url);
  assert.ok(safeReaderURL("http://example.com:443/"));
  assert.ok(safeReaderURL("https://example.com:80/"));
});

test("reparses hostile markup and retains only safe allowlisted content", () => {
  const hostile = `<p onclick="x()">safe <b><i>nested</p></b><a href="jav&#x61;script:alert(1)">bad</a><a href="data:text/html,x">data</a><img src="data:image/svg+xml,x" onerror="x()"><svg><a href="javascript:x"><script>x()</script></a></svg><math><mi>x</mi></math><script>alert(1)</script><p><img src="https://img.example/x" alt="ok" onerror="x()"></p>`;
  const clean = sanitizeArticle(hostile, "https://example.com/");
  assert.match(clean, /safe <b><i>nested<\/i><\/b>/);
  assert.match(clean, /<img src="https:\/\/img.example\/x" alt="ok"/);
  assert.doesNotMatch(clean, /onclick|onerror|javascript:|data:|<svg|<math|<script|<mi/i);
});

test("blocks a private redirect before fetching it and follows no more than three redirects", async () => {
  assert.equal(safeReaderURL("http://127.0.0.1/secret"), undefined);
  assert.equal(safeReaderURL("http://[::1]/secret"), undefined);
  assert.equal(safeReaderURL("http://[::ffff:7f00:1]/secret"), undefined);
  assert.equal(safeReaderURL("http://[fe90::1]/secret"), undefined);
  assert.equal(safeReaderURL("http://192.168.1.4/secret"), undefined);
  let calls = 0;
  await assert.rejects(fetchArticle("https://public.example.com/", async () => {
    calls++;
    return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } });
  }), /blocked address/);
  assert.equal(calls, 1);
  calls = 0;
  await assert.rejects(fetchArticle("https://public.example.com/", async () => {
    calls++;
    return new Response(null, { status: 302, headers: { location: `/hop-${calls}` } });
  }), /Too many redirects/);
  assert.equal(calls, 4);
});

test("readBody decodes Content-Type charsets and falls back safely on unknown encodings", async () => {
  const latin1 = new Uint8Array([0x43, 0x61, 0x66, 0xe9]); // "Café" in iso-8859-1
  const res = new Response(latin1, { headers: { "content-type": "text/html; charset=iso-8859-1" } });
  assert.equal(await readBody(res), "Café");

  const weird = new Response(new Uint8Array([0x48, 0x69]), { headers: { "content-type": "text/html; charset=nonexistent-encoding" } });
  assert.equal(await readBody(weird), "Hi");
});

test("drops only a leading h1 that matches the displayed title", async () => {
  const headline = "A long enough duplicate headline for the reader";
  const body = `<p>${"Readable article text, with useful details. ".repeat(4)}</p><p>Another paragraph with enough readable text to pass extraction heuristics.</p>`;
  const match = await fetchArticle("https://example.com/story", async () => response(
    `<html><head><title>${headline}</title></head><body><article><h1>${headline}</h1>${body}<h1>${headline}</h1><p>${"Trailing section that stays after a later matching heading. ".repeat(2)}</p></article></body></html>`,
  ));
  assert.doesNotMatch(match.content, new RegExp(`^<h1>${headline}</h1>`));
  assert.match(match.content, /Readable article text/);
  assert.match(match.content, new RegExp(`<h1>${headline}</h1>`), "non-leading matching h1 is kept");

  const distinct = await fetchArticle("https://example.com/story", async () => response(
    `<html><head><title>${headline}</title></head><body><article><h1>A different long enough section heading here</h1>${body}</article></body></html>`,
  ));
  assert.match(distinct.content, /^<h1>A different long enough section heading here<\/h1>/);

  const kept = dropMatchingLeadingH1(`<h2>${headline}</h2>\n<p>Body copy that is long enough to remain.</p>`, headline);
  assert.match(kept, /^<h2>/, "matching h2 is not treated as a duplicate title");
});

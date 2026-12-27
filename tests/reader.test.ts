import test from "node:test";
import assert from "node:assert/strict";
import { dropMatchingLeadingH1, extract, fetchArticle, readBody, safeReaderURL, sanitizeArticle } from "../lib/reader.ts";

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

test("preserves lists, short paragraphs, sections, code and isolated images", () => {
  const long = "Readable article text, with useful details about the topic at hand.";
  const html = `<article><h2>Section</h2><p>${long}</p><p>Short.</p><ul><li>Alpha</li><li>Beta <strong>bold</strong></li></ul><ol><li>First</li><li>Second</li></ol><pre><code>const x = 1;\nconsole.log(x);</code></pre><img src="https://images.example.org/solo.jpg" alt="Solo"><figure><img src="https://images.example.org/fig.jpg" alt="Fig"><figcaption>Caption text</figcaption></figure></article>`;
  const { content } = extract(html, "https://example.com/");
  assert.match(content, /<h2>Section<\/h2>/);
  assert.match(content, /<p>Short\.<\/p>/);
  assert.match(content, /<ul><li>Alpha<\/li><li>Beta <strong>bold<\/strong><\/li><\/ul>/);
  assert.match(content, /<ol><li>First<\/li><li>Second<\/li><\/ol>/);
  assert.match(content, /<pre><code>const x = 1;/);
  assert.match(content, /<img src="https:\/\/images\.example\.org\/solo\.jpg" alt="Solo"/);
  assert.match(content, /<figure><img src="https:\/\/images\.example\.org\/fig\.jpg"/);
  assert.match(content, /<figcaption>Caption text<\/figcaption>/);
});

test("does not duplicate nested blocks inside figure or list items", () => {
  const long = "Readable article text, with useful details about the topic at hand.";
  const html = `<article><p>${long}</p><figure><img src="https://images.example.org/a.jpg" alt="A"><figcaption><p>Nested caption paragraph kept once.</p></figcaption></figure><ul><li><p>Nested list paragraph</p></li><li>Plain item</li></ul></article>`;
  const { content } = extract(html, "https://example.com/");
  assert.equal([...content.matchAll(/Nested caption paragraph kept once/g)].length, 1);
  assert.equal([...content.matchAll(/<figure>/g)].length, 1);
  assert.doesNotMatch(content, /<\/figure>\s*<p>Nested caption/);
  assert.equal([...content.matchAll(/Nested list paragraph/g)].length, 1);
  assert.match(content, /<ul><li><p>Nested list paragraph<\/p><\/li><li>Plain item<\/li><\/ul>/);
});

test("short-only chrome still fails closed while mixed short body is kept", () => {
  assert.equal(extract("<article><p>Subscribe to continue</p><ul><li>a</li></ul></article>", "https://example.com/").content, "");
  const mixed = extract(
    `<article><p>${"Readable article text, with useful details. ".repeat(2)}</p><p>Ok.</p><p><img src="https://images.example.org/wrap.jpg" alt=""></p><img src="https://images.example.org/x.jpg" alt=""></article>`,
    "https://example.com/",
  );
  assert.match(mixed.content, /<p>Ok\.<\/p>/);
  assert.match(mixed.content, /<img src="https:\/\/images\.example\.org\/wrap\.jpg"/);
  assert.match(mixed.content, /<img src="https:\/\/images\.example\.org\/x\.jpg"/);
});

test("reader keeps short article content without importing navigation menus or hidden blocks", () => {
  const result = extract(`<main><nav><ol><li>Account links</li></ol></nav>
    <article><p>Here is a complete paragraph about the topic of the article.</p>
    <section><h2>UI</h2><p>Try this.</p></section>
    <p hidden>Hidden text</p><form><input><p>Join now</p></form></article></main>`, "https://example.com/");
  assert.doesNotMatch(result.content, /Account links|Hidden text|Join now/);
  assert.match(result.content, /<h2>UI<\/h2>\s*<p>Try this.<\/p>/);
});

test("uses a publisher's marked prose without navigation, recommendations or hidden variants", () => {
  const body = "<p>A real article with enough detail to fill the first paragraph.</p><h2>Results</h2><p>Short.</p>";
  for (const marker of ['itemprop="articleBody"', 'class="main article-body"']) {
    const html = `<article><a><img src="/icon-arrow.svg"></a><h1>Page heading</h1>
      <div aria-hidden="true"><div ${marker}>Hidden copy</div></div>
      <div ${marker}>${body}<button>Share</button></div>
      <section><p>More articles on this topic.</p><img src="/more.jpg"></section></article>`;
    assert.equal(extract(html, "https://example.com").content, body.replaceAll("><", ">\n<"));
  }
});

test("keeps split sections, genuine diagrams and unmarked prose when a body marker is empty", () => {
  const body = "<p>The first substantial paragraph with more than a few words.</p>";
  const page = `<article><img src="/icon-arrow-right.svg" alt=""><div class="article-body"></div>
    ${body}<img src="/diagram.svg" alt="Topology"></article>`;
  const result = extract(page, "https://example.com").content;
  assert.match(result, /Topology/);
  assert.doesNotMatch(result, /arrow-right/);
  const split = `<article><div class="article-body">${body}</div><div class="article-body"><p>Conclusion</p></div></article>`;
  assert.match(extract(split, "https://example.com").content, /first substantial[\s\S]*Conclusion/);
});

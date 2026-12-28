import test from "node:test";
import assert from "node:assert/strict";
import { ARTICLE_MIN_WORDS, classifyLink, inspectLink, readLink } from "../lib/link-preview.ts";

const para = (n: number) => `<p>${"Long read words keep the reader company through the page. ".repeat(n)}</p>`;
const page = (body: string, head = "") => `<html><head><title>T</title>${head}</head><body><article>${body}</article></body></html>`;

test("long reads with clear main content are articles; apps, code, docs, video and files never are", () => {
  assert.equal(classifyLink({ url: "https://blog.example.com/post", words: ARTICLE_MIN_WORDS, blocks: 6 }), "article");
  assert.equal(classifyLink({ url: "https://blog.example.com/post", words: ARTICLE_MIN_WORDS - 1, blocks: 6 }), "link");
  assert.equal(classifyLink({ url: "https://blog.example.com/post", words: 2000, blocks: 2 }), "link", "one wall of text is not clear main content");
  for (const url of ["https://github.com/a/b", "https://www.youtube.com/watch?v=1", "https://docs.example.com/x", "https://example.com/docs/x", "https://apps.apple.com/app/x", "https://example.com/paper.pdf"]) {
    assert.equal(classifyLink({ url, words: 5000, blocks: 40 }), "link", url);
  }
  assert.equal(classifyLink({ url: "https://example.com/v", words: 5000, blocks: 40, ogType: "video.other" }), "link");
});

test("readLink takes og metadata, keeps only safe https covers, and sanitizes the body", () => {
  const html = page(Array.from({ length: 12 }, () => para(10)).join("") + `<script>alert(1)</script><p onclick="x()">Last paragraph with enough words in it.</p>`,
    `<meta property="og:title" content="An essay"><meta property="og:description" content="Short &amp; sweet"><meta property="og:image" content="/cover.jpg"><meta name="author" content="Ada">`);
  const { preview, article } = readLink(html, "https://blog.example.com/essay");
  assert.equal(preview.kind, "article");
  assert.equal(preview.title, "An essay");
  assert.equal(preview.description, "Short & sweet");
  assert.equal(preview.image, "https://blog.example.com/cover.jpg");
  assert.equal(preview.site, "blog.example.com");
  assert.ok(article && !/script|onclick/.test(article.content));
  assert.equal(article!.author, "Ada");
  assert.equal(readLink(page(para(3), `<meta property="og:image" content="http://blog.example.com/c.jpg">`), "https://blog.example.com/").preview.image, "https://blog.example.com/c.jpg", "http covers upgrade to https");
  assert.equal(readLink(page(para(3), `<meta property="og:image" content="https://127.0.0.1/c.jpg">`), "https://blog.example.com/").preview.image, undefined, "no private covers");
});

test("inspectLink fails closed to a compact domain card and never fetches private hosts", async () => {
  let calls = 0;
  const result = await inspectLink(900001, "http://127.0.0.1/admin", async () => { calls++; return new Response("x"); });
  assert.equal(calls, 0);
  assert.deepEqual(result.preview, { kind: "link", url: "http://127.0.0.1/admin", site: "127.0.0.1" });
  const ok = await inspectLink(900002, "https://blog.example.com/a", async () => new Response(page(Array.from({ length: 10 }, () => para(10)).join("")), { headers: { "content-type": "text/html" } }));
  assert.equal(ok.preview.kind, "article");
  assert.ok(ok.article?.content);
});

test("readLink finds covers in late, reversed, twitter, secure, relative, and icon tags", () => {
  const pad = `<style>${"x".repeat(40_000)}</style>`;
  const late = page(para(3), `${pad}<meta content="https://cdn.example.com/a.jpg?x=1&amp;y=2" property="og:image">`);
  assert.equal(readLink(late, "https://blog.example.com/p").preview.image, "https://cdn.example.com/a.jpg?x=1&y=2");

  const twitter = page(para(3), `<meta name="twitter:image:src" content="//cdn.example.com/t.jpg">`);
  assert.equal(readLink(twitter, "https://blog.example.com/p").preview.image, "https://cdn.example.com/t.jpg");

  const secure = page(para(3), `<meta property="og:image:secure_url" content="https://cdn.example.com/s.jpg">`);
  assert.equal(readLink(secure, "https://blog.example.com/p").preview.image, "https://cdn.example.com/s.jpg");

  const imageSrc = page(para(3), `<link rel="image_src" href="/hero.png">`);
  assert.equal(readLink(imageSrc, "https://blog.example.com/p").preview.image, "https://blog.example.com/hero.png");

  const icon = page(para(3), `<link rel="apple-touch-icon" href="/profile.png?s=180">`);
  assert.equal(readLink(icon, "https://blog.example.com/p").preview.image, "https://blog.example.com/profile.png?s=180");
});

test("readLink keeps loopback fixture covers on http when https is not allowed", () => {
  const fixtureAllow = (href: string) => href.startsWith("http://127.0.0.1:");
  const html = page(para(3), `<meta property="og:image" content="/e2e/thumb.svg">`);
  assert.equal(readLink(html, "http://127.0.0.1:4179/e2e/frame-ok", fixtureAllow, "http://127.0.0.1:4179/e2e/frame-ok").preview.image, "http://127.0.0.1:4179/e2e/thumb.svg");
});

test("readLink drops a leading h1 that matches the display title after classification", () => {
  const headline = "A long enough duplicate headline for article view";
  const blocks = Array.from({ length: 8 }, () => para(12)).join("");
  const html = page(`<h1>${headline}</h1>${blocks}<h2>Section two with a distinct heading</h2>${para(8)}`,
    `<meta property="og:title" content="${headline}">`);
  const { preview, article } = readLink(html, "https://blog.example.com/essay");
  assert.equal(preview.kind, "article");
  assert.equal(preview.title, headline);
  assert.ok(article);
  assert.equal(article!.title, headline);
  assert.doesNotMatch(article!.content, new RegExp(`^<h1>${headline}</h1>`));
  assert.match(article!.content, /<h2>Section two with a distinct heading<\/h2>/);
  assert.ok((preview.words || 0) >= ARTICLE_MIN_WORDS);

  const distinct = readLink(page(`<h1>A different long enough opening heading text</h1>${blocks}`,
    `<meta property="og:title" content="${headline}">`), "https://blog.example.com/essay");
  assert.match(distinct.article!.content, /^<h1>A different long enough opening heading text<\/h1>/);
});

test("readLink extracts JSON-LD and token-based link icons; inspectLink marks 403/challenges transient and caps non-article reads", async () => {
  const ldHtml = `<html><head><link rel="icon apple-touch-icon" href="/apple.png"><script type="application/ld+json">${JSON.stringify({ "@type": "BlogPosting", headline: "Structured Title", description: "LD summary", author: { name: "Grace" }, image: { url: "https://cdn.example.com/ld.jpg" } })}</script></head><body>${para(1)}</body></html>`;
  const ldResult = readLink(ldHtml, "https://blog.example.com/ld");
  assert.equal(ldResult.preview.title, "Structured Title");
  assert.equal(ldResult.preview.description, "LD summary");
  assert.equal(ldResult.preview.image, "https://cdn.example.com/ld.jpg");

  const forbidden = await inspectLink(900010, "https://walled.example.com/a", async () => new Response("denied", { status: 403, headers: { "content-type": "text/html" } }));
  assert.equal(forbidden.transient, true);
  assert.equal(forbidden.preview.title, undefined);

  const challenge = await inspectLink(900011, "https://cf.example.com/a", async () => new Response("<html><head><title>Just a moment...</title></head><body></body></html>", { status: 200, headers: { "content-type": "text/html" } }));
  assert.equal(challenge.transient, true);
  assert.equal(challenge.preview.title, undefined);

  let cancelled = false;
  const gh = await inspectLink(900012, "https://github.com/org/repo", async () => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(`<html><head><meta property="og:title" content="Repo"></head><body>`));
      controller.enqueue(new TextEncoder().encode("x".repeat(3 * 1024 * 1024)));
    },
    cancel() { cancelled = true; },
  }), { headers: { "content-type": "text/html" } }));
  assert.equal(gh.preview.kind, "link");
  assert.equal(gh.preview.title, "Repo");
  assert.equal(cancelled, true);
});

test("a reader retry bypasses a transient preview failure and reuses a successful result", async () => {
  let calls = 0;
  const url = "https://paper.example.org/essay";
  const fetcher = async () => {
    if (++calls === 1) throw new Error("Temporary failure");
    return new Response(page(para(12).repeat(6)), { headers: { "content-type": "text/html" } });
  };
  assert.equal((await inspectLink(900095, url, fetcher)).transient, true);
  assert.equal((await inspectLink(900095, url, fetcher)).transient, true);
  assert.ok((await inspectLink(900095, url, fetcher, undefined, true)).article?.words);
  assert.ok((await inspectLink(900095, url, fetcher, undefined, true)).article?.words);
  assert.equal(calls, 2);
});

test("only a verified publisher suffix is removed from a card and its reader headline", () => {
  const body = "<h1>Field notes</h1><p>Several observations from a day in the mountains.</p>";
  const result = readLink(page(body, '<meta property="og:title" content="Field notes | Journal"><meta property="og:site_name" content="Journal">'), "https://example.com/story");
  assert.equal(result.preview.title, "Field notes");
  assert.equal(result.article?.title, "Field notes");
  assert.doesNotMatch(result.article!.content, /<h1>/);
  const distinct = readLink(page(body, '<meta property="og:title" content="Field notes | Part two">'), "https://example.com/story");
  assert.equal(distinct.preview.title, "Field notes | Part two");
});

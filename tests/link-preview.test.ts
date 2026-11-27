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

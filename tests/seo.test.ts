import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { canonicalRedirect, APP_VERSION, SITE_DESCRIPTION, SITE_ORIGIN, SITE_TITLE } from "../lib/site.ts";

const root = new URL("..", import.meta.url);

test("robots.txt allows crawlers and lists the sitemap", async () => {
  const robots = await readFile(new URL("public/robots.txt", root), "utf8");
  assert.match(robots, /User-agent: \*\nAllow: \//);
  assert.match(robots, /Sitemap: https:\/\/hacx\.tech\/sitemap\.xml/);
  assert.doesNotMatch(robots, /Disallow: \//);
  assert.equal([...robots.matchAll(/^User-agent:/gm)].length, 1);
});

test("sitemap lists only hacx.tech canonical pages with lastmod dates", async () => {
  const xml = await readFile(new URL("public/sitemap.xml", root), "utf8");
  for (const path of [
    "/",
    "/about",
    "/faq",
    "/install",
    "/connect",
    "/privacy",
    "/guidelines",
    "/tech-news",
    "/ai",
    "/startups",
    "/blog",
    "/blog/hacker-news-clients",
    "/blog/tech-twitter-alternative",
    "/blog/finding-old-hn-discussions",
    "/blog/how-hacx-keeps-hn-fast",
  ]) {
    assert.match(xml, new RegExp(`<loc>https://hacx\\.tech${path === "/" ? "/" : path}</loc>`));
  }
  assert.match(xml, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  assert.doesNotMatch(xml, /<changefreq>|<priority>/);
  assert.doesNotMatch(xml, /workers\.dev/);
  assert.doesNotMatch(xml, /view=/);
  assert.doesNotMatch(xml, /hacx\.tech\/feed/);
});

test("SiteHead accepts dynamic image dimensions and /feed normalizes view params", async () => {
  const head = await readFile(new URL("components/site-head.tsx", root), "utf8");
  assert.match(head, /imageWidth = 1200/);
  assert.match(head, /imageHeight = 630/);
  assert.match(head, /content=\{String\(imageWidth\)\}/);
  assert.match(head, /content=\{String\(imageHeight\)\}/);
  const feedPage = await readFile(new URL("app/feed/page.tsx", root), "utf8");
  assert.match(feedPage, /const view = Array\.isArray\(p\.view\) \? p\.view\[0\] : p\.view;/);
  assert.match(feedPage, /imageWidth: isPost \? 512 : 1200/);
  assert.match(feedPage, /imageHeight: isPost \? 512 : 630/);
});

test("homepage SEO strings use the hacx brand line and a positive description", async () => {
  const pkg = JSON.parse(await readFile(new URL("package.json", root), "utf8")) as { version: string };
  assert.equal(APP_VERSION, pkg.version);
  assert.equal(SITE_TITLE, "hacx: A Better Tech Twitter (Hacker News in an X-style feed)");
  assert.equal(
    SITE_DESCRIPTION,
    "hacx is a better tech Twitter: Hacker News stories and discussions in a fast X-style feed. Free, no ads, installs as an app.",
  );
  assert.equal(SITE_ORIGIN, "https://hacx.tech");
  assert.doesNotMatch(SITE_TITLE + SITE_DESCRIPTION, /unofficial|affiliated/i);
});

test("canonical redirect is off unless explicitly enabled", () => {
  const request = new Request("https://hacx.midjourney450.workers.dev/about");
  assert.equal(canonicalRedirect(request, false), null);
  const response = canonicalRedirect(request, true);
  assert.ok(response);
  assert.equal(response.status, 301);
  assert.equal(response.headers.get("location"), "https://hacx.tech/about");
});

test("canonical redirect never loops and leaves hacx.tech and local origins alone", () => {
  assert.equal(canonicalRedirect(new Request("https://hacx.tech/"), true), null);
  assert.equal(canonicalRedirect(new Request("https://hacx.tech/sitemap.xml"), true), null);
  assert.equal(canonicalRedirect(new Request("https://hacx.tech/manifest.webmanifest"), true), null);
  assert.equal(canonicalRedirect(new Request("http://127.0.0.1:5173/"), true), null);
  const sitemap = canonicalRedirect(new Request("https://hacx.midjourney450.workers.dev/sitemap.xml?x=1"), true);
  assert.ok(sitemap);
  assert.equal(sitemap.status, 301);
  assert.equal(sitemap.headers.get("location"), "https://hacx.tech/sitemap.xml?x=1");
  const manifest = canonicalRedirect(new Request("https://hacx.midjourney450.workers.dev/manifest.webmanifest"), true);
  assert.equal(manifest?.headers.get("location"), "https://hacx.tech/manifest.webmanifest");
  const www = canonicalRedirect(new Request("https://www.hacx.tech/about?x=1"), true);
  assert.ok(www);
  assert.equal(www.status, 301);
  assert.equal(www.headers.get("location"), "https://hacx.tech/about?x=1");
  assert.equal(canonicalRedirect(new Request("https://www.hacx.tech/"), false), null);
  assert.equal(canonicalRedirect(new Request("https://hacx.tech/"), true), null);
});

test("llms.txt uses hacx and does not include an affiliation disclaimer", async () => {
  const text = await readFile(new URL("public/llms.txt", root), "utf8");
  assert.match(text, /^# hacx/m);
  assert.match(text, /^> hacx is a better tech Twitter: Hacker News stories and discussions in a fast X-style feed\.$/m);
  assert.doesNotMatch(text, /unofficial|affiliated with/i);
});

test("public marketing copy has no unofficial wording", async () => {
  const files = [
    "lib/site.ts",
    "lib/json-ld.ts",
    "components/landing-page.tsx",
    "components/landing-actions.tsx",
    "app/about/page.tsx",
    "app/faq/page.tsx",
    "app/install/page.tsx",
    "app/privacy/page.tsx",
    "app/guidelines/page.tsx",
    "app/tech-news/page.tsx",
    "app/ai/page.tsx",
    "app/startups/page.tsx",
    "app/blog/page.tsx",
    "app/blog/finding-old-hn-discussions/page.tsx",
    "app/blog/how-hacx-keeps-hn-fast/page.tsx",
    "public/llms.txt",
    "public/robots.txt",
    "public/manifest.webmanifest",
  ];
  for (const file of files) {
    const text = await readFile(new URL(file, root), "utf8");
    assert.doesNotMatch(text, /unofficial/i, file);
    if (file !== "app/about/page.tsx") {
      assert.doesNotMatch(text, /affiliated with/i, file);
    }
  }
  const about = await readFile(new URL("app/about/page.tsx", root), "utf8");
  assert.match(about, /<p className="marketing-fine">Not affiliated with Y Combinator or X\.<\/p>/);
  assert.equal([...about.matchAll(/affiliated with/gi)].length, 1);
  const seoCss = await readFile(new URL("app/seo.css", root), "utf8");
  assert.doesNotMatch(seoCss, /seo-landing|landing-details|clip:\s*rect/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("..", import.meta.url);
const read = (path: string) => readFile(new URL(path, root), "utf8");

test("/connect is an indexable canonical page with a direct Find CTA", async () => {
  const page = await read("app/connect/page.tsx");
  assert.match(page, /const PATH = "\/connect";/);
  assert.match(page, /const meta = pageMeta\(PATH, TITLE, DESCRIPTION\);/);
  assert.match(page, /<SiteHead \{\.\.\.meta\} \/>/);
  assert.match(page, /<JsonLd data=\{connectJsonLd\} \/>/);
  assert.match(page, /className="marketing-cta" href="\/feed\?view=find"/);
  assert.doesNotMatch(page, /noindex/);
  assert.doesNotMatch(page, /unofficial/i);
});

test("/connect structured data describes the page and its visible questions", async () => {
  const page = await read("app/connect/page.tsx");
  assert.match(page, /"@type": "WebPage"/);
  assert.match(page, /"@type": "FAQPage"/);
  assert.ok(page.includes('"@id": `${SITE_ORIGIN}${PATH}#faq`'));
  assert.match(page, /"mainEntity": SECTIONS\.map/);
  for (const question of [
    "How does hacx Find work?",
    "Who can publish a listing?",
    "How do private introductions work?",
    "What are examples of specific asks?",
    "Is hacx Find part of Hacker News?",
  ]) {
    assert.ok(page.includes(question), `missing visible question: ${question}`);
  }
});

test("/connect copy covers Find facts without invented social proof", async () => {
  const page = await read("app/connect/page.tsx");
  for (const pattern of [
    /opt-in public profiles/,
    /filter by topic, role, stage or shared fit/,
    /self-reported/,
    /Signed-in Hacker News users can publish, edit or remove their own listing/,
    /Founder, Investor or Builder/,
    /up to 360 characters/,
    /recipient accepts before either person can message/,
    /withdraw/,
    /decline/,
    /disconnect/,
    /block/,
    /separate from story-based Compare notes/,
    /not posted to Hacker News/,
  ]) {
    assert.match(page, pattern);
  }
  assert.doesNotMatch(page, /testimonial|reviews?\b|trusted by|rated\b|million|\d+%/i);
});

test("/connect is in the sitemap and linked from the public footer", async () => {
  const sitemap = await read("public/sitemap.xml");
  assert.match(sitemap, /<loc>https:\/\/hacx\.tech\/connect<\/loc>/);
  assert.doesNotMatch(sitemap, /view=|\/feed/);
  const marketing = await read("components/marketing.tsx");
  const footer = marketing.slice(marketing.indexOf("<footer"), marketing.indexOf("</footer>"));
  assert.match(footer, /<a href="\/connect">Connect<\/a>/);
});

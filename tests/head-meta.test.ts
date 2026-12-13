import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const layoutUrl = new URL("../app/layout.tsx", import.meta.url);
const pageUrl = new URL("../app/page.tsx", import.meta.url);

function headContents(source: string) {
  const start = source.indexOf("<head>");
  const end = source.indexOf("</head>", start);
  assert.notEqual(start, -1, "RootLayout must render a <head>");
  assert.notEqual(end, -1, "RootLayout must close its <head>");
  return source.slice(start + "<head>".length, end);
}

test("manifest is hand-written in the real <head>", async () => {
  const source = await readFile(layoutUrl, "utf8");
  const head = headContents(source);
  assert.match(head, /<link rel="manifest" href="\/manifest\.webmanifest" \/>/);
  // Vinext streams the metadata export into a hidden <div> in <body>; a second
  // manifest link there would make Android Chrome ignore the real one.
  assert.equal((source.match(/<link rel="manifest"/g) ?? []).length, 1);
});

test("PWA icon and Apple mobile metas are in the <head>", async () => {
  const head = headContents(await readFile(layoutUrl, "utf8"));
  for (const tag of [
    '<link rel="icon" href="/favicon.svg" />',
    '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />',
    '<meta name="mobile-web-app-capable" content="yes" />',
    '<meta name="apple-mobile-web-app-capable" content="yes" />',
    '<meta name="apple-mobile-web-app-title" content="Hacx" />',
    '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
  ]) {
    assert.ok(head.includes(tag), `missing from <head>: ${tag}`);
  }
});

test("layout owns only constant social tags; per-page tags moved to the page", async () => {
  const head = headContents(await readFile(layoutUrl, "utf8"));
  for (const tag of [
    '<meta property="og:site_name" content="Hacx" />',
    '<meta property="og:type" content="website" />',
    '<meta name="twitter:card" content="summary_large_image" />',
  ]) {
    assert.ok(head.includes(tag), `missing from <head>: ${tag}`);
  }
  // These are rendered by Home and hoisted into <head> by React 19; keeping
  // them in the layout would produce duplicate title/og/twitter tags.
  for (const fragment of [
    "<title>",
    'name="description"',
    'property="og:title"',
    'property="og:description"',
    'property="og:image"',
    'name="twitter:title"',
    'name="twitter:description"',
    'name="twitter:image"',
  ]) {
    assert.ok(!head.includes(fragment), `per-page tag still in the layout <head>: ${fragment}`);
  }
  assert.doesNotMatch(head, /https?:\/\//, "constant social tags must not introduce absolute URLs");
});

test("empty metadata export is gone; viewport, theme colors and theme script stay", async () => {
  const source = await readFile(layoutUrl, "utf8");
  assert.doesNotMatch(source, /export const metadata/, "a metadata export would be duplicated in the hidden body div");
  assert.match(source, /export const viewport: Viewport = \{/);
  const head = headContents(source);
  assert.equal((head.match(/<meta name="theme-color"/g) ?? []).length, 2);
  assert.match(head, /<meta name="theme-color" content="#ffffff" media="\(prefers-color-scheme: light\)" \/>/);
  assert.match(head, /<meta name="theme-color" content="#000000" media="\(prefers-color-scheme: dark\)" \/>/);
  assert.match(head, /localStorage\.getItem\("hacx-preferences"\)/);
  assert.match(head, /document\.documentElement\.dataset\.theme=t/);
});

test("page.tsx renders share tags directly and has no metadata export", async () => {
  const source = await readFile(pageUrl, "utf8");
  assert.doesNotMatch(source, /generateMetadata/, "generateMetadata streams tags into a hidden body div");
  assert.doesNotMatch(source, /export const metadata/, "a metadata export streams tags into a hidden body div");
  assert.match(source, /<SiteHead[\s>]/, "Home must render share tags via SiteHead (hoisted into <head>)");
  const feedSource = await readFile(new URL("../app/feed/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(feedSource, /generateMetadata/, "feed/page.tsx must not use generateMetadata");
  assert.doesNotMatch(feedSource, /export const metadata/, "feed/page.tsx must not export metadata");
  assert.match(feedSource, /<SiteHead[\s>]/, "FeedPage must render share tags via SiteHead");
  assert.match(feedSource, /robots="noindex, follow"/, "FeedPage must mark /feed as noindex, follow");
  const head = await readFile(new URL("../components/site-head.tsx", import.meta.url), "utf8");
  for (const fragment of [
    "<title>",
    'name="description"',
    'property="og:title"',
    'property="og:description"',
    'property="og:image"',
    'name="twitter:title"',
    'name="twitter:image"',
    "rel=\"canonical\"",
  ]) {
    assert.ok(head.includes(fragment) || head.includes(fragment.replace('"', "'")), `missing share tag from SiteHead: ${fragment}`);
  }
});

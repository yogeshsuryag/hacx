import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const layoutUrl = new URL("../app/layout.tsx", import.meta.url);

function headContents(source: string) {
  const start = source.indexOf("<head>");
  const end = source.indexOf("</head>", start);
  assert.notEqual(start, -1, "RootLayout must render a <head>");
  assert.notEqual(end, -1, "RootLayout must close its <head>");
  return source.slice(start + "<head>".length, end);
}

test("manifest, title and description are hand-written in the real <head>", async () => {
  const source = await readFile(layoutUrl, "utf8");
  const head = headContents(source);
  assert.match(head, /<title>Hacx<\/title>/);
  assert.match(head, /<meta name="description" content="Hacker News" \/>/);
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

test("social metadata is in the <head> with relative image URLs", async () => {
  const head = headContents(await readFile(layoutUrl, "utf8"));
  for (const tag of [
    '<meta property="og:title" content="Hacx" />',
    '<meta property="og:description" content="Hacker News" />',
    '<meta property="og:site_name" content="Hacx" />',
    '<meta property="og:type" content="website" />',
    '<meta property="og:image" content="/icons/icon-512.png" />',
    '<meta name="twitter:card" content="summary" />',
    '<meta name="twitter:title" content="Hacx" />',
    '<meta name="twitter:description" content="Hacker News" />',
    '<meta name="twitter:image" content="/icons/icon-512.png" />',
  ]) {
    assert.ok(head.includes(tag), `missing from <head>: ${tag}`);
  }
  assert.doesNotMatch(head, /https?:\/\//, "social tags must use relative image URLs");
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

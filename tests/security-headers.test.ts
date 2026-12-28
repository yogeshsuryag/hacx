import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contentSecurityPolicy, isFingerprintedAsset, proxySecurityHeaders, securityHeaders, withSecurityHeaders } from "../lib/security-headers.ts";

test("every response gets nosniff, referrer, permissions, frame and CSP headers", () => {
  const headers = securityHeaders();
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.equal(headers["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.equal(headers["X-Frame-Options"], "DENY");
  for (const feature of ["camera=()", "microphone=()", "geolocation=()", "payment=()"]) assert.match(headers["Permissions-Policy"], new RegExp(feature.replace(/[()]/g, "\\$&")));
  assert.match(headers["Strict-Transport-Security"], /max-age=\d+/);
  const r = withSecurityHeaders(Response.json({}));
  assert.equal(r.headers.get("x-frame-options"), "DENY");
  const frozen = withSecurityHeaders(Response.redirect("https://hacx.test/", 302));
  assert.equal(frozen.headers.get("x-content-type-options"), "nosniff", "immutable headers are copied, not dropped");
});

test("CSP: self by default, no framing of Hacx, no plugins, https images and frames only", () => {
  const csp = Object.fromEntries(contentSecurityPolicy().split("; ").map(d => { const [k, ...v] = d.split(" "); return [k, v.join(" ")]; }));
  assert.equal(csp["default-src"], "'self'");
  assert.equal(csp["frame-ancestors"], "'none'");
  assert.equal(csp["object-src"], "'none'");
  assert.equal(csp["base-uri"], "'self'");
  assert.equal(csp["connect-src"], "'self' https://cloudflareinsights.com");
  assert.match(csp["script-src"], /https:\/\/static\.cloudflareinsights\.com/);
  assert.match(csp["img-src"], /https:/);
  assert.doesNotMatch(csp["img-src"], /http:/);
  assert.match(csp["frame-src"], /'self'/);
  assert.match(csp["frame-src"], /https:/);
  assert.doesNotMatch(csp["script-src"], /unsafe-eval/);
  assert.match(contentSecurityPolicy(true), /ws:/, "dev keeps Vite HMR working");
});

test("in-app browser iframe is sandboxed without top navigation or modals, and sends no referrer", () => {
  const source = readFileSync(new URL("../components/web-sheet.tsx", import.meta.url), "utf8");
  const sandboxes = [...source.matchAll(/sandbox=\{?["']([^"']+)["']\}?/g)].map(m => m[1].split(" "));
  // Also pick up DIRECT_SANDBOX / PROXY_SANDBOX constants.
  const consts = [...source.matchAll(/SANDBOX = "([^"]+)"/g)].map(m => m[1].split(" "));
  const all = [...sandboxes, ...consts];
  assert.ok(all.length >= 1);
  for (const sandbox of all) {
    assert.ok(!sandbox.some(token => /top-navigation|modals|downloads/.test(token)));
    assert.ok(sandbox.includes("allow-scripts"));
  }
  const proxy = source.includes("PROXY_SANDBOX")
    ? source.match(/PROXY_SANDBOX = "([^"]+)"/)?.[1].split(" ") || []
    : [];
  if (proxy.length) assert.ok(!proxy.includes("allow-same-origin"), "proxied pages must not inherit the Hacx origin");
  assert.match(source, /<iframe[\s\S]*?referrerPolicy="no-referrer"/);
});

test("external links in components always use rel=noopener noreferrer", () => {
  for (const file of ["web-sheet", "stories", "common", "feed", "dialogs", "feedback-dialog", "settings", "source-preview", "reader"]) {
    const source = readFileSync(new URL(`../components/${file}.tsx`, import.meta.url), "utf8");
    for (const match of source.matchAll(/target="_blank"[^>]*/g)) assert.match(match[0], /rel="noopener noreferrer"/, `${file}: ${match[0].slice(0, 60)}`);
  }
});

test("proxy responses can be framed by Hacx, stay out of search indexes, and do not lock down the page CSP", () => {
  const headers = proxySecurityHeaders();
  assert.equal(headers["X-Frame-Options"], "SAMEORIGIN");
  assert.equal(headers["Content-Security-Policy"], "frame-ancestors 'self'");
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.equal(headers["X-Robots-Tag"], "noindex, nofollow");
  const proxied = withSecurityHeaders(new Response("<html></html>"), false, new Request("https://hacx.test/api/proxy?url=https://example.com"));
  assert.equal(proxied.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.equal(proxied.headers.get("content-security-policy"), "frame-ancestors 'self'");
  assert.equal(proxied.headers.get("x-robots-tag"), "noindex, nofollow");
  const page = withSecurityHeaders(new Response("<html></html>"), false, new Request("https://hacx.test/"));
  assert.equal(page.headers.get("x-frame-options"), "DENY");
  assert.equal(page.headers.get("vary"), "Cookie");
  const withVary = withSecurityHeaders(new Response("<html></html>", { headers: { Vary: "Accept-Encoding" } }), false, new Request("https://hacx.test/"));
  assert.equal(withVary.headers.get("vary"), "Accept-Encoding, Cookie");
  const about = withSecurityHeaders(new Response("<html></html>"), false, new Request("https://hacx.test/about"));
  assert.equal(about.headers.get("vary"), null);
});

test("hashed /_next/static assets get a one-year immutable cache; HTML and the SW stay uncached", () => {
  assert.equal(isFingerprintedAsset("/_next/static/chunks/index-BXcfsBXD.js"), true);
  assert.equal(isFingerprintedAsset("/sw.js"), false);
  assert.equal(isFingerprintedAsset("/"), false);
  const asset = withSecurityHeaders(new Response("ok"), false, new Request("https://hacx.tech/_next/static/chunks/app.js"));
  assert.equal(asset.headers.get("cache-control"), "public, max-age=31536000, immutable");
  for (const path of ["/", "/sw.js", "/about"]) {
    const r = withSecurityHeaders(new Response("<html></html>"), false, new Request("https://hacx.tech" + path));
    assert.equal(r.headers.get("cache-control"), null);
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contentSecurityPolicy, securityHeaders, withSecurityHeaders } from "../lib/security-headers.ts";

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
  assert.equal(csp["connect-src"], "'self'");
  assert.match(csp["img-src"], /https:/);
  assert.doesNotMatch(csp["img-src"], /http:/);
  assert.equal(csp["frame-src"], "https:");
  assert.doesNotMatch(csp["script-src"], /unsafe-eval/);
  assert.match(contentSecurityPolicy(true), /ws:/, "dev keeps Vite HMR working");
});

test("in-app browser iframe is sandboxed without top navigation or modals, and sends no referrer", () => {
  const source = readFileSync(new URL("../components/web-sheet.tsx", import.meta.url), "utf8");
  const sandbox = source.match(/sandbox="([^"]+)"/)?.[1].split(" ") || [];
  assert.deepEqual(new Set(sandbox), new Set(["allow-scripts", "allow-same-origin", "allow-forms", "allow-popups", "allow-popups-to-escape-sandbox"]));
  assert.ok(!sandbox.some(token => /top-navigation|modals|downloads/.test(token)));
  assert.match(source, /<iframe[\s\S]*?referrerPolicy="no-referrer"/);
});

test("external links in components always use rel=noopener noreferrer", () => {
  for (const file of ["web-sheet", "stories", "common", "feed", "dialogs", "settings", "source-preview", "reader"]) {
    const source = readFileSync(new URL(`../components/${file}.tsx`, import.meta.url), "utf8");
    for (const match of source.matchAll(/target="_blank"[^>]*/g)) assert.match(match[0], /rel="noopener noreferrer"/, `${file}: ${match[0].slice(0, 60)}`);
  }
});

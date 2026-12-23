import test from "node:test";
import assert from "node:assert/strict";
import {
  isChallengePage,
  isHtmlContentType,
  isImageContentType,
  proxyFallbackHtml,
  proxyImageHtml,
  proxyURL,
  rewriteProxiedHtml,
  stripFrameHeaders,
} from "../lib/proxy.ts";

test("proxyURL allows public http(s) and rejects private hosts", () => {
  assert.equal(proxyURL("https://github.com/x")?.href, "https://github.com/x");
  assert.equal(proxyURL("http://example.com/")?.protocol, "http:");
  assert.equal(proxyURL("https://127.0.0.1/"), undefined);
  assert.equal(proxyURL("https://192.168.1.1/"), undefined);
  assert.equal(proxyURL("https://10.0.0.1/"), undefined);
  assert.equal(proxyURL("javascript:alert(1)"), undefined);
  assert.equal(proxyURL("https://localhost/"), undefined);
});

test("proxyURL allows the configured loopback fixture only in dev", () => {
  const base = "http://127.0.0.1:4453";
  assert.equal(proxyURL("http://127.0.0.1:4453/e2e/frame-deny", true, base)?.href, "http://127.0.0.1:4453/e2e/frame-deny");
  assert.equal(proxyURL("http://127.0.0.1:9999/e2e/frame-deny", true, base), undefined, "other loopback ports stay blocked");
  assert.equal(proxyURL("http://127.0.0.1:4453/e2e/frame-deny", false, base), undefined, "production keeps the SSRF guard");
});

test("rewriteProxiedHtml injects <base>, sandbox shim, and strips meta CSP + stylesheet CORS attributes", () => {
  const html = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="frame-ancestors 'none'"><link rel="stylesheet" href="https://cdn.example/app.css" integrity="sha384-abc" crossorigin="anonymous"><title>X</title></head><body><img src="/logo.png"></body></html>`;
  const out = rewriteProxiedHtml(html, "https://github.com/foo");
  assert.match(out, /<head><base href="https:\/\/github\.com\/foo"><script>/i);
  assert.doesNotMatch(out, /content-security-policy/i);
  assert.match(out, /<link rel="stylesheet" href="https:\/\/cdn\.example\/app\.css">/i);
  assert.doesNotMatch(out, /integrity=|crossorigin=/i);
  assert.match(out, /localStorage/);
  assert.match(out, /hacx-proxy-nav/);
  assert.match(out, /<img src="\/logo\.png">/);
  const noHead = rewriteProxiedHtml("<html><body>Hi</body></html>", "https://arxiv.org/abs/1");
  assert.match(noHead, /<html><head><base href="https:\/\/arxiv\.org\/abs\/1"><\/head><script>/i);
});

test("stripFrameHeaders drops framing, encoding, length, cookie, and isolation headers", () => {
  const headers = stripFrameHeaders(new Headers({
    "x-frame-options": "DENY",
    "content-security-policy": "frame-ancestors 'none'",
    "content-security-policy-report-only": "default-src 'none'",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-embedder-policy": "require-corp",
    "cross-origin-resource-policy": "same-origin",
    "content-encoding": "br",
    "content-length": "999",
    "set-cookie": "sid=secret; HttpOnly",
    "content-type": "text/html",
  }));
  for (const dropped of ["x-frame-options", "content-security-policy", "cross-origin-resource-policy", "content-encoding", "content-length", "set-cookie"]) {
    assert.equal(headers.get(dropped), null, dropped);
  }
  assert.equal(headers.get("content-type"), "text/html");
  assert.equal(isHtmlContentType("text/html; charset=utf-8"), true);
  assert.equal(isHtmlContentType("application/pdf"), false);
  assert.equal(isImageContentType("image/webp; charset=binary"), true);
});

test("detects bot challenge pages and renders non-JSON fallback/image bridges", () => {
  assert.equal(isChallengePage(new Response("ok", { headers: { "cf-mitigated": "challenge" } })), true);
  assert.equal(isChallengePage(new Response("ok"), "<html><head><title>Just a moment...</title></head></html>"), true);
  assert.equal(isChallengePage(new Response("ok"), "<html><head><title>Real post</title></head></html>"), false);
  assert.match(proxyFallbackHtml("unavailable"), /hacx-proxy-failed/);
  assert.match(proxyImageHtml("https://example.com/a.png"), /<img src="https:\/\/example\.com\/a\.png"/);
});

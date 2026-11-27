import test from "node:test";
import assert from "node:assert/strict";
import { isHtmlContentType, proxyURL, rewriteProxiedHtml, stripFrameHeaders } from "../lib/proxy.ts";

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

test("rewriteProxiedHtml injects <base> and strips meta CSP", () => {
  const html = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="frame-ancestors 'none'"><title>X</title></head><body><img src="/logo.png"></body></html>`;
  const out = rewriteProxiedHtml(html, "https://github.com/foo");
  assert.match(out, /<head><base href="https:\/\/github.com\/foo">/i);
  assert.doesNotMatch(out, /content-security-policy/i);
  assert.match(out, /<img src="\/logo.png">/);
  const noHead = rewriteProxiedHtml("<html><body>Hi</body></html>", "https://arxiv.org/abs/1");
  assert.match(noHead, /<html><head><base href="https:\/\/arxiv.org\/abs\/1"><\/head>/i);
});

test("stripFrameHeaders drops framing and isolation headers", () => {
  const headers = stripFrameHeaders(new Headers({
    "x-frame-options": "DENY",
    "content-security-policy": "frame-ancestors 'none'",
    "content-security-policy-report-only": "default-src 'none'",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-embedder-policy": "require-corp",
    "content-type": "text/html",
  }));
  assert.equal(headers.get("x-frame-options"), null);
  assert.equal(headers.get("content-security-policy"), null);
  assert.equal(headers.get("content-type"), "text/html");
  assert.equal(isHtmlContentType("text/html; charset=utf-8"), true);
  assert.equal(isHtmlContentType("application/pdf"), false);
});

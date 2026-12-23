import { test } from "node:test";
import assert from "node:assert/strict";
import { createFrameCache, devFixtureURL, devFixtureValidator, frameDecision, inspectFrame } from "../lib/frame.ts";

const headers = (entries: [string, string][] = []) => {
  const value = new Headers();
  for (const [key, item] of entries) value.append(key, item);
  return value;
};

test("frameDecision frames only pages without XFO or a restrictive frame-ancestors", () => {
  assert.deepEqual(frameDecision(headers()), { frameable: true });
  for (const value of ["DENY", "SAMEORIGIN", "ALLOW-FROM https://example.com", "allow-from *", ""])
    assert.equal(frameDecision(headers([["x-frame-options", value]])).frameable, false, value);
  assert.equal(frameDecision(headers([["x-frame-options", "DENY"]])).reason, "x-frame-options");
});

test("frameDecision inspects every CSP header and accepts only a wildcard ancestor", () => {
  for (const value of ["frame-ancestors 'none'", "frame-ancestors 'self'", "frame-ancestors https://hacx.test", "frame-ancestors"])
    assert.equal(frameDecision(headers([["content-security-policy", value]])).frameable, false, value);
  assert.equal(frameDecision(headers([["content-security-policy", "frame-ancestors 'none'"]])).reason, "frame-ancestors");
  assert.equal(frameDecision(headers([["content-security-policy", "default-src 'self'; frame-ancestors *"]])).frameable, true);
  assert.equal(frameDecision(headers([["content-security-policy", "frame-ancestors https: *"]])).frameable, true);
  // Repeated CSP fields must not let a permissive one hide a restrictive one.
  const repeated = headers([
    ["content-security-policy", "default-src 'self'"],
    ["content-security-policy", "frame-ancestors 'self'"],
  ]);
  assert.equal(frameDecision(repeated).frameable, false);
  const withWildcard = headers([
    ["content-security-policy", "frame-ancestors 'none'"],
    ["content-security-policy", "frame-ancestors *"],
  ]);
  assert.equal(frameDecision(withWildcard).frameable, true);
  assert.equal(frameDecision(headers([["x-frame-options", "SAMEORIGIN"], ["content-security-policy", "frame-ancestors *"]])).reason, "x-frame-options");
});

test("frameDecision fails closed for a non-https final URL", () => {
  assert.deepEqual(frameDecision(headers(), false), { frameable: false, reason: "mixed-content" });
  assert.equal(frameDecision(headers([["content-security-policy", "frame-ancestors *"]]), false).frameable, false);
});

test("inspectFrame re-validates every redirect hop with the public SSRF guard", async () => {
  let calls = 0;
  await assert.rejects(inspectFrame("https://public.example.com/story", {
    fetcher: async () => {
      calls++;
      return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/secret" } });
    },
  }), /blocked address/);
  assert.equal(calls, 1);
});

test("inspectFrame reads headers only and reports the final URL and decision", async () => {
  let cancelled = false;
  const result = await inspectFrame("https://public.example.com/story", {
    fetcher: async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode("body")); },
      cancel() { cancelled = true; },
    }), { headers: { "content-type": "text/html" } }),
  });
  assert.equal(result.finalUrl, "https://public.example.com/story");
  assert.equal(result.frameable, true);
  assert.equal(cancelled, true, "the response body must be cancelled immediately");
});

test("dev fixture mapping is dev-only, loopback-only and validation is origin-bound", () => {
  assert.equal(devFixtureURL("https://example.test/story", "/e2e/frame-ok", undefined), undefined);
  assert.equal(devFixtureURL("https://real.example/story", "/e2e/frame-ok", "http://127.0.0.1:4453"), undefined);
  assert.equal(devFixtureURL("https://example.test/story", "/e2e/frame-ok", "https://evil.example"), undefined);
  const fixture = devFixtureURL("https://example.test/story", "/e2e/frame-ok", "http://127.0.0.1:4453");
  assert.equal(fixture, "http://127.0.0.1:4453/e2e/frame-ok");
  const validate = devFixtureValidator(fixture!);
  assert.equal(validate(fixture!)?.href, fixture);
  assert.equal(validate("http://127.0.0.1:4453/other")?.href, "http://127.0.0.1:4453/other");
  assert.equal(validate("http://127.0.0.1:9999/other"), undefined);
  assert.equal(validate("http://169.254.169.254/latest/meta-data"), undefined);
});

test("frame cache is bounded and expires entries", () => {
  const cache = createFrameCache(3, 1000);
  const result = { url: "https://example.com", finalUrl: "https://example.com", frameable: true };
  for (let id = 1; id <= 3; id++) cache.set(id, result);
  assert.equal(cache.size, 3);
  cache.set(4, result);
  assert.equal(cache.size, 1, "reaching the cap clears stale entries");
  assert.equal(cache.get(4), result);
  const expiring = createFrameCache(3, -1);
  expiring.set(1, result);
  assert.equal(expiring.get(1), undefined);
});

test("inspectFrame classifies images, non-HTML documents, and bot challenges without false proxy fallback", async () => {
  const img = await inspectFrame("https://cdn.example.com/photo.png", {
    fetcher: async () => new Response("img", { headers: { "content-type": "image/png" } }),
  });
  assert.deepEqual(img, { url: "https://cdn.example.com/photo.png", finalUrl: "https://cdn.example.com/photo.png", frameable: false, reason: "image", kind: "image" });

  const pdf = await inspectFrame("https://arxiv.org/pdf/2501.00001", {
    fetcher: async () => new Response("%PDF", { headers: { "content-type": "application/pdf" } }),
  });
  assert.deepEqual(pdf, { url: "https://arxiv.org/pdf/2501.00001", finalUrl: "https://arxiv.org/pdf/2501.00001", frameable: false, reason: "non-html", kind: "other" });

  const challenge = await inspectFrame("https://blocked.example.com/post", {
    fetcher: async () => new Response("blocked", { status: 403, headers: { "cf-mitigated": "challenge", "content-type": "text/html" } }),
  });
  assert.deepEqual(challenge, { url: "https://blocked.example.com/post", finalUrl: "https://blocked.example.com/post", frameable: false, reason: "challenge" });
});

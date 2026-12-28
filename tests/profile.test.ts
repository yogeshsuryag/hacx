import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeEmail, normalizeGithub, normalizeLinkedin, normalizePhone, normalizeProfileInput,
  normalizeWebsite, normalizeX, publicProfile, cleanText,
} from "../lib/profile.ts";
import {
  MEDIA_MAX_BYTES, coverCrop, isWebp, mediaUrl, readMediaBytes, validateMedia, validateMediaHeader,
} from "../lib/profile-media.ts";
import { requireOrigin, requireSameOrigin } from "../lib/request-origin.ts";

test("X and GitHub accept handles and URLs and store the bare handle", () => {
  assert.equal(normalizeX("@abc_1"), "abc_1");
  assert.equal(normalizeX("https://x.com/abc_1?s=20"), "abc_1");
  assert.equal(normalizeX("twitter.com/abc_1"), "abc_1");
  assert.equal(normalizeX("https://www.twitter.com/abc_1/status/1"), "abc_1");
  assert.equal(normalizeGithub("@some-user"), "some-user");
  assert.equal(normalizeGithub("https://github.com/some-user/repo"), "some-user");
  assert.equal(normalizeX(""), "");
  assert.throws(() => normalizeX("https://evil.com/abc"));
  assert.throws(() => normalizeX("toolonghandle_12345"));
  assert.throws(() => normalizeGithub("-bad"));
  assert.throws(() => normalizeGithub("a--b"));
  assert.throws(() => normalizeGithub("https://x.com/abc"));
});

test("LinkedIn takes a slug, in/<slug> or a URL", () => {
  assert.equal(normalizeLinkedin("jane-doe"), "jane-doe");
  assert.equal(normalizeLinkedin("in/jane-doe"), "jane-doe");
  assert.equal(normalizeLinkedin("https://www.linkedin.com/in/jane-doe/"), "jane-doe");
  assert.equal(normalizeLinkedin("in.linkedin.com/in/jane-doe"), "jane-doe");
  assert.throws(() => normalizeLinkedin("https://evil.com/in/jane"));
  assert.throws(() => normalizeLinkedin("https://linkedin.com/company/acme"));
  assert.throws(() => normalizeLinkedin("a b"));
});

test("website is https only", () => {
  assert.equal(normalizeWebsite("https://Example.com/"), "https://example.com");
  assert.equal(normalizeWebsite("example.com/me"), "https://example.com/me");
  assert.throws(() => normalizeWebsite("http://example.com"));
  assert.throws(() => normalizeWebsite("javascript:alert(1)"));
  assert.throws(() => normalizeWebsite("https://user:pw@example.com"));
  assert.throws(() => normalizeWebsite("https://localhost"));
  assert.throws(() => normalizeWebsite("not a url"));
});

test("email and phone are validated and normalized", () => {
  assert.equal(normalizeEmail(" Me@Example.COM "), "Me@example.com");
  assert.throws(() => normalizeEmail("nope"));
  assert.throws(() => normalizeEmail("a@b"));
  assert.throws(() => normalizeEmail("<x>@example.com"));
  assert.equal(normalizePhone("+91 98765-43210"), "+919876543210");
  assert.equal(normalizePhone("(555) 123-4567"), "5551234567");
  assert.equal(normalizePhone(""), "");
  assert.throws(() => normalizePhone("12345"));
  assert.throws(() => normalizePhone("+1234567890123456"));
  assert.throws(() => normalizePhone("call me"));
});

test("text is stripped of control characters and angle brackets and length limited", () => {
  assert.equal(cleanText("  a\n\tb <script>  ", 40, "Name"), "a b script");
  assert.throws(() => cleanText("x".repeat(41), 40, "Name"));
  const ok = normalizeProfileInput({ display_name: "Ada", x: "", github: "", website: "" });
  assert.equal(ok.display_name, "Ada");
  assert.throws(() => normalizeProfileInput(null));
});

test("public profile exposes only public fields and marks hacx users", () => {
  const none = publicProfile(null);
  assert.equal(none.is_hacx, false);
  const row = { display_name: "Ada", x_handle: "ada", preferences: "{\"secret\":1}" } as never;
  const p = publicProfile(row);
  assert.equal(p.is_hacx, true);
  assert.equal(JSON.stringify(p).includes("secret"), false);
  assert.deepEqual(Object.keys(p).sort(), ["avatar_v", "banner_v", "display_name", "email", "github", "is_hacx", "linkedin", "phone", "website", "x"]);
});

test("media validation accepts only small WebP images of a known kind", () => {
  const webp = new Uint8Array([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBPVP8 "), 1, 2, 3, 4]);
  assert.equal(validateMedia("avatar", "image/webp", webp), "avatar");
  assert.equal(validateMedia("banner", "image/webp", webp), "banner");
  assert.throws(() => validateMedia("cover", "image/webp", webp), /Unknown/);
  assert.throws(() => validateMedia("avatar", "image/png", webp), /WebP/);
  assert.throws(() => validateMedia("avatar", "image/webp", new Uint8Array(30)), /WebP/);
  assert.throws(() => validateMedia("avatar", "image/webp", new Uint8Array()), /Empty/);
  const big = new Uint8Array(MEDIA_MAX_BYTES + 1); big.set(webp);
  assert.throws(() => validateMedia("avatar", "image/webp", big), /too large/);
  assert.equal(isWebp(webp), true);
});

test("coverCrop centre-crops to fill the target frame", () => {
  assert.deepEqual(coverCrop(1000, 500, 400, 400), { sx: 250, sy: 0, sw: 500, sh: 500 });
  assert.deepEqual(coverCrop(500, 1000, 1500, 500), { sx: 0, sy: 416, sw: 500, sh: 167 });
  assert.deepEqual(coverCrop(400, 400, 400, 400), { sx: 0, sy: 0, sw: 400, sh: 400 });
  assert.equal(mediaUrl("a b", "banner", 5), "/api/profile/media?user=a%20b&kind=banner&v=5");
});

test("requireSameOrigin allows same-origin media upload/delete while blocking CSRF", () => {
  const origin = "https://hacx.tech";
  assert.doesNotThrow(() => requireSameOrigin(new Request(`${origin}/api/profile/media?kind=avatar`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "image/webp" },
  })));
  assert.doesNotThrow(() => requireSameOrigin(new Request(`${origin}/api/profile/media?kind=banner`, {
    method: "DELETE",
    headers: { Origin: origin },
  })));
  assert.throws(() => requireSameOrigin(new Request(`${origin}/api/profile/media?kind=avatar`, {
    method: "POST",
    headers: { "Content-Type": "image/webp" },
  })), /refresh Hacx/);
  assert.throws(() => requireSameOrigin(new Request(`${origin}/api/profile/media?kind=avatar`, {
    method: "DELETE",
    headers: { Origin: "null" },
  })), /refresh Hacx/);
  assert.throws(() => requireSameOrigin(new Request(`${origin}/api/profile/media?kind=avatar`, {
    method: "DELETE",
    headers: { Origin: "https://evil.example" },
  })), /refresh Hacx/);
});

test("requireOrigin keeps strict JSON requirement for other routes", () => {
  const origin = "https://hacx.tech";
  assert.doesNotThrow(() => requireOrigin(new Request(`${origin}/api/profile`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
  })));
  assert.throws(() => requireOrigin(new Request(`${origin}/api/profile`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "image/webp" },
  })), /Expected JSON/);
  assert.throws(() => requireOrigin(new Request(`${origin}/api/profile`, {
    method: "DELETE",
    headers: { Origin: origin },
  })), /Expected JSON/);
  assert.throws(() => requireOrigin(new Request(`${origin}/api/profile`, {
    method: "POST",
    headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
  })), /refresh Hacx/);
  assert.throws(() => requireOrigin(new Request(`${origin}/api/profile`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  })), /refresh Hacx/);
});

test("validateMediaHeader rejects wrong kinds and non-WebP content types before buffering", () => {
  assert.equal(validateMediaHeader("avatar", "image/webp"), "avatar");
  assert.equal(validateMediaHeader("banner", "image/webp"), "banner");
  assert.throws(() => validateMediaHeader("cover", "image/webp"), /Unknown/);
  for (const mime of [null, "application/json", "image/png", "multipart/form-data", "image/webp; charset=binary"]) {
    assert.throws(() => validateMediaHeader("avatar", mime), /WebP/);
  }
});

test("readMediaBytes enforces the byte cap from both Content-Length and stream chunks", async () => {
  const origin = "https://hacx.tech";
  const webp = new Uint8Array([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBPVP8 "), 1, 2, 3, 4]);
  const ok = await readMediaBytes(new Request(`${origin}/api/profile/media?kind=avatar`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "image/webp" },
    body: webp,
  }));
  assert.deepEqual(ok, webp);
  assert.equal(validateMedia("avatar", "image/webp", ok), "avatar");

  await assert.rejects(readMediaBytes(new Request(`${origin}/api/profile/media?kind=avatar`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "image/webp", "Content-Length": String(MEDIA_MAX_BYTES + 1) },
    body: webp,
  })), /too large/);

  let cancelled = false;
  let sent = 0;
  const chunk = new Uint8Array(64 * 1024);
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= 4) { controller.close(); return; }
      sent += 1;
      controller.enqueue(chunk);
    },
    cancel() { cancelled = true; },
  });
  await assert.rejects(readMediaBytes(new Request(`${origin}/api/profile/media?kind=avatar`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "image/webp", "Content-Length": "16" },
    body: stream,
    duplex: "half",
  } as RequestInit)), /too large/);
  assert.equal(cancelled, true);

  const empty = await readMediaBytes(new Request(`${origin}/api/profile/media?kind=avatar`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "image/webp" },
  }));
  assert.equal(empty.length, 0);
  assert.throws(() => validateMedia("avatar", "image/webp", empty), /Empty/);
});

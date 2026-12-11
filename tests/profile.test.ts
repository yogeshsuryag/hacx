import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeEmail, normalizeGithub, normalizeLinkedin, normalizePhone, normalizeProfileInput,
  normalizeWebsite, normalizeX, publicProfile, cleanText,
} from "../lib/profile.ts";
import { MEDIA_MAX_BYTES, coverCrop, isWebp, mediaBytes, mediaOriginError, mediaUrl, validateMedia } from "../lib/profile-media.ts";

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
  assert.equal(normalizeLinkedin("https://www.linkedin.com/in/jane.doe/"), "jane.doe");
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

test("profile images accept a same-origin WebP upload and a body-less delete", () => {
  assert.equal(mediaOriginError(null, "https://hacx.tech", "image/webp", false), "Please refresh Hacx and try again.");
  assert.equal(mediaOriginError("https://evil.example", "https://hacx.tech", "image/webp", false), "Please refresh Hacx and try again.");
  assert.equal(mediaOriginError("https://hacx.tech", "https://hacx.tech", "application/json", false), "Images must be WebP.");
  assert.equal(mediaOriginError("https://hacx.tech", "https://hacx.tech", "image/webp", false), null);
  assert.equal(mediaOriginError("https://hacx.tech", "https://hacx.tech", null, true), null);
});

test("stored profile images round-trip from array buffers, views and base64", () => {
  const webp = new Uint8Array([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBPVP8 "), 1, 2, 3, 4]);
  assert.deepEqual(mediaBytes(webp.buffer.slice(webp.byteOffset, webp.byteOffset + webp.byteLength)), webp);
  assert.deepEqual(mediaBytes(webp), webp);
  assert.deepEqual(mediaBytes([...webp]), webp);
  assert.deepEqual(mediaBytes(Buffer.from(webp).toString("base64")), webp);
  assert.throws(() => mediaBytes(null), /image/);
});

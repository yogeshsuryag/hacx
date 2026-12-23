import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { inflateSync } from "node:zlib";
import { parseSharedDraft, sharedDraftStorageKey } from "../lib/share-target.ts";

// Tiny PNG reader (no test-only dependency): 8-bit, non-interlaced, colour
// types 2 and 6, all five scanline filters. Enough to verify our own icons.
function paeth(a: number, b: number, c: number) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function decodePng(bytes: Buffer) {
  assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "not a PNG");
  let offset = 8, width = 0, height = 0, depth = 0, colorType = 0, interlace = 0;
  const idat: Buffer[] = [];
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const chunk = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      depth = chunk[8];
      colorType = chunk[9];
      interlace = chunk[12];
    } else if (type === "IDAT") idat.push(chunk);
    else if (type === "IEND") break;
    offset += 12 + length;
  }
  assert.equal(depth, 8, "expected 8-bit PNG");
  assert.equal(interlace, 0, "expected non-interlaced PNG");
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  assert.ok(channels, `unsupported PNG colour type ${colorType}`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  assert.equal(raw.length, height * (stride + 1));
  const data = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? data[y * stride + x - channels] : 0;
      const b = y > 0 ? data[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? data[(y - 1) * stride + x - channels] : 0;
      let value = raw[line + x];
      if (filter === 1) value = (value + a) & 255;
      else if (filter === 2) value = (value + b) & 255;
      else if (filter === 3) value = (value + ((a + b) >> 1)) & 255;
      else if (filter === 4) value = (value + paeth(a, b, c)) & 255;
      else assert.equal(filter, 0, `unsupported PNG filter ${filter}`);
      data[y * stride + x] = value;
    }
  }
  return { width, height, channels, data };
}

type Image = ReturnType<typeof decodePng>;
function pixel(img: Image, x: number, y: number) {
  const i = (y * img.width + x) * img.channels;
  return { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2], a: img.channels === 4 ? img.data[i + 3] : 255 };
}
function glyphBBox(img: Image) {
  let minX = img.width, minY = img.height, maxX = -1, maxY = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const p = pixel(img, x, y);
      if (isOrange(p)) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { minX, minY, maxX, maxY };
}
function isOrange(p: { r: number; g: number; b: number; a: number }) {
  return p.a === 255 && p.r > 225 && p.g > 75 && p.g < 125 && p.b < 70;
}
async function icon(name: string) {
  return decodePng(await readFile(new URL(`../public/icons/${name}`, import.meta.url)));
}

test("manifest advertises install, update, display and share behavior", async () => {
  const manifest = JSON.parse(await readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.id, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.start_url, "/feed");
  assert.equal(manifest.share_target.action, "/feed?share=1");
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.display_override.includes("standalone"));
  assert.ok(!manifest.display_override.includes("fullscreen"), "immersive fullscreen is not the chosen nav-bar option");
  assert.equal(manifest.theme_color, "#000000");
  assert.equal(manifest.background_color, "#000000");
  assert.equal(manifest.launch_handler.client_mode, "focus-existing");
  assert.equal(manifest.share_target.params.url, "url");
});

test("manifest keeps any and maskable icons separate with valid purposes", async () => {
  const manifest = JSON.parse(await readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  const purposes = manifest.icons.map((icon: { purpose: string }) => icon.purpose);
  assert.deepEqual([...new Set(purposes)].sort(), ["any", "maskable"]);
  for (const icon of manifest.icons) {
    assert.ok(["any", "maskable"].includes(icon.purpose));
    assert.equal(icon.type, "image/png");
  }
  for (const size of ["192", "512"]) {
    assert.ok(manifest.icons.some((i: { purpose: string; sizes: string }) => i.purpose === "any" && i.sizes === `${size}x${size}`));
    assert.ok(manifest.icons.some((i: { purpose: string; sizes: string }) => i.purpose === "maskable" && i.sizes === `${size}x${size}`));
  }
  for (const shortcut of manifest.shortcuts) {
    assert.match(shortcut.url, /^\/feed\?view=/);
    assert.equal(shortcut.icons[0].src, "/icons/icon-192.png");
    assert.equal(shortcut.icons[0].sizes, "192x192");
  }
});

test("generated icons are opaque, full-bleed black and correctly sized", async () => {
  for (const [name, size] of [
    ["icon-192.png", 192], ["icon-512.png", 512],
    ["maskable-192.png", 192], ["maskable-512.png", 512],
    ["apple-touch-icon.png", 180], ["favicon-32.png", 32],
  ] as const) {
    const img = await icon(name);
    assert.equal(img.width, size, `${name} width`);
    assert.equal(img.height, size, `${name} height`);
    for (const [x, y] of [[0, 0], [size - 1, 0], [0, size - 1], [size - 1, size - 1]]) {
      const p = pixel(img, x, y);
      assert.ok(p.a === 255 && p.r + p.g + p.b < 30, `${name} corner ${x},${y} must be opaque black`);
    }
  }
  const big = await icon("icon-512.png");
  const other = await icon("maskable-512.png");
  assert.notDeepEqual(big.data, other.data, "any and maskable must not be identical bytes");
});

test("icons are an orange Geist x on black, with maskable x inside the safe zone", async () => {
  for (const [name, size] of [["maskable-192.png", 192], ["maskable-512.png", 512]] as const) {
    const box = glyphBBox(await icon(name));
    assert.ok(box.maxX >= 0, `${name}: no orange glyph found`);
    // Adaptive-icon safe zone is the centre 66%; leave a little room for AA.
    assert.ok(box.minX >= size * 0.15 && box.maxX <= size * 0.85, `${name}: glyph ${box.minX}..${box.maxX} must sit in the safe zone`);
    assert.ok(box.minY >= size * 0.15 && box.maxY <= size * 0.85, `${name}: glyph ${box.minY}..${box.maxY} must sit in the safe zone`);
    assert.ok(box.maxX - box.minX >= size * 0.4, `${name}: glyph too small`);
  }
  for (const [name, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["apple-touch-icon.png", 180]] as const) {
    const box = glyphBBox(await icon(name));
    assert.ok(box.maxX >= 0, `${name}: no orange glyph found`);
    assert.ok(box.minX >= size * 0.08 && box.maxX <= size * 0.92, `${name}: glyph outside centre 80%`);
    assert.ok(box.minY >= size * 0.08 && box.maxY <= size * 0.92, `${name}: glyph outside centre 80%`);
  }
  const anyBox = glyphBBox(await icon("icon-512.png"));
  const maskBox = glyphBBox(await icon("maskable-512.png"));
  assert.ok(maskBox.maxX - maskBox.minX < (anyBox.maxX - anyBox.minX) * 0.9, "maskable x must be smaller than the any icon");
});

test("icons come from one source and installed clients refetch them", async () => {
  const source = await readFile(new URL("../public/icons/hacx-mark.svg", import.meta.url), "utf8");
  const favicon = await readFile(new URL("../public/favicon.svg", import.meta.url), "utf8");
  const generator = await readFile(new URL("../scripts/gen-icons.mjs", import.meta.url), "utf8");
  assert.match(source, /<rect width="128" height="128" fill="#000" \/>/);
  assert.match(source, /fill="#ef622d"/);
  assert.match(source, /M46 0H192L576 531H431Z/);
  assert.match(source, /M54 531H199L583 0H438Z/);
  assert.match(source, /id="hacx-glyph"/);
  assert.match(generator, /hacx-mark\.svg/);
  assert.match(generator, /scale\(0\.58\)/);
  assert.match(favicon, /rx="28"/);
  assert.match(favicon, /fill="#000"/);
  const sw = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.match(sw, /VERSION='hacx-v10'/);
  assert.match(sw, /'\/feed'/);
  assert.match(sw, /\/icons\/maskable-512\.png/);
});

test("share target creates the composer's actual signed-in or guest draft", () => {
  assert.deepEqual(parseSharedDraft("?share=1&title=Story&url=https%3A%2F%2Fexample.com"), {
    title: "Story", text: "https://example.com", url: "https://example.com",
  });
  assert.equal(parseSharedDraft("?title=not-shared"), null);
  assert.equal(sharedDraftStorageKey(), "hacx-draft-guest-post");
  assert.equal(sharedDraftStorageKey("alice"), "hacx-draft-alice-post");
});

test("update prompt never applies while a draft is present", async () => {
  const component = await readFile(new URL("../components/install.tsx", import.meta.url), "utf8");
  assert.match(component, /disabled=\{hasDraft\}/);
  assert.match(component, /if \(hasDraft \|\| !update\) return/);
});

test("install card uses ROUND4 sheet timing and captures the prompt early", async () => {
  const component = await readFile(new URL("../components/install.tsx", import.meta.url), "utf8");
  const css = await readFile(new URL("../app/pwa.css", import.meta.url), "utf8");
  assert.match(component, /addEventListener\("beforeinstallprompt"/);
  assert.match(component, /event\.preventDefault\(\)/);
  assert.match(component, /hacx-install-dismissed-at/);
  assert.match(component, /14 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(component, /Faster, full screen, works offline/);
  assert.match(css, /animation: install-card-in var\(--dur-sheet-in\) var\(--ease-emph\) both/);
  assert.match(css, /animation: install-card-out var\(--dur-sheet-out\) var\(--ease-out\) both/);
  assert.match(css, /@media \(display-mode: standalone\), \(display-mode: fullscreen\), \(display-mode: minimal-ui\)/);
});

test("splash hand-off disarms the cap keyframe, holds with coyote settle, then eases out", async () => {
  const css = await readFile(new URL("../app/x-splash.css", import.meta.url), "utf8");
  const component = await readFile(new URL("../components/splash.tsx", import.meta.url), "utf8");
  const layout = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");
  assert.match(css, /animation: hacx-splash-cap 1\.98s linear forwards/);
  assert.match(css, /87\.8788%, 100% \{ opacity: 0; visibility: hidden|0%, 87\.8788% \{ opacity: 1/);
  assert.match(css, /#hacx-splash\.hacx-splash-armed\s*\{\s*animation:\s*none;/);
  assert.match(css, /transition: opacity 240ms cubic-bezier\(\.23, 1, \.32, 1\)/);
  assert.doesNotMatch(css, /hacx-splash-zoom|scale\(40\)/);
  assert.match(component, /hacx-first-load/);
  assert.match(component, /hacx-splash-armed/);
  assert.match(component, /const LOOP_MS = 580/);
  assert.match(component, /const COYOTE_MS = 90/);
  assert.match(component, /const CAP_LOOPS = 3/);
  assert.match(component, /loopEnd\(/);
  assert.match(component, /transitionend/);
  assert.match(layout, /hacx-splash-seen/);
  assert.match(layout, /classList\.add\("hacx-first-load"\)/);
  assert.match(layout, /<HacxX loader/);
});

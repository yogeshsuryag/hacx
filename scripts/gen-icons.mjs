// Generates every raster Hacx icon from the single vector source in
// public/icons/hacx-mark.svg. Uses `sharp`, which is already installed as a
// transitive dependency of the Cloudflare toolchain (no new dependency).
//
//   node scripts/gen-icons.mjs
//
// `any` icons are full-bleed orange squares: no transparent corners, and the
// Geist x glyph inside the centre 80%. `maskable` icons are opaque black with
// a small rounded Hacx tile in the centre, well inside every mask's safe zone.

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const iconDir = join(root, "public", "icons");
const source = await readFile(join(iconDir, "hacx-mark.svg"), "utf8");

const glyphOpen = '<g id="hacx-glyph">';
if (!source.includes('id="hacx-glyph"')) {
  throw new Error("hacx-mark.svg must contain <g id=\"hacx-glyph\">");
}

// Maskable (launcher + Android's OS splash): X-style, a small Hacx tile on
// the black launch background. Android shows the maskable icon on the splash
// at ~240dp, so a 36% tile reads as ~20% of a phone's width, matching the
// in-app splash overlay (app/x-splash.css) that takes over from it.
const tile = source
  .replace('<rect width="128" height="128" fill="#ef622d" />', '<rect width="128" height="128" rx="28" fill="#ef622d" />')
  .replace(/^<svg[^>]*>\n?/, "").replace(/<\/svg>\s*$/, "");
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#000" /><g transform="translate(64 64) scale(0.36) translate(-64 -64)">${tile}</g></svg>`;

async function render(svg, size, name) {
  const png = await sharp(Buffer.from(svg)).resize(size, size, { fit: "fill" }).png().toBuffer();
  await writeFile(join(iconDir, name), png);
  console.log(`${name} (${size}x${size}, ${png.length} bytes)`);
}

await Promise.all([
  render(source, 192, "icon-192.png"),
  render(source, 512, "icon-512.png"),
  render(maskable, 192, "maskable-192.png"),
  render(maskable, 512, "maskable-512.png"),
  render(source, 180, "apple-touch-icon.png"),
  render(source, 32, "favicon-32.png"),
]);

// The browser-tab vector keeps its rounded square (browsers apply their own
// corner mask to PWA icons); the glyph is still the same single source.
const favicon = source.replace(
  '<rect width="128" height="128" fill="#ef622d" />',
  '<rect width="128" height="128" rx="28" fill="#ef622d" />',
);
await writeFile(join(root, "public", "favicon.svg"), favicon);
console.log("favicon.svg");

// Open Graph: Geist x on black, 1200×630.
const ogX = source
  .replace('<rect width="128" height="128" fill="#ef622d" />', '<rect width="128" height="128" fill="#000" />')
  .replace('fill="#fff"', 'fill="#ef622d"');
const og = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="#000"/><g transform="translate(600 315) scale(2.4) translate(-64 -64)">${ogX.replace(/^<svg[^>]*>\n?/, "").replace(/<\/svg>\s*$/, "")}</g></svg>`;
{
  const png = await sharp(Buffer.from(og)).resize(1200, 630, { fit: "fill" }).png().toBuffer();
  await writeFile(join(iconDir, "og-1200x630.png"), png);
  console.log(`og-1200x630.png (1200x630, ${png.length} bytes)`);
}

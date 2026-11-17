// Generates every raster Hacx icon from the single vector source in
// public/icons/hacx-mark.svg. Uses `sharp`, which is already installed as a
// transitive dependency of the Cloudflare toolchain (no new dependency).
//
//   node scripts/gen-icons.mjs
//
// `any` icons are full-bleed orange squares: no transparent corners, and the
// h+arrow glyph inside the centre 80%. `maskable` icons keep the same opaque
// background but scale the glyph into the centre 60% so Android's circle and
// squircle masks never crop the arrow.

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const iconDir = join(root, "public", "icons");
const source = await readFile(join(iconDir, "hacx-mark.svg"), "utf8");

const glyphOpen = '<g id="hacx-glyph">';
if (!source.includes(glyphOpen)) {
  throw new Error("hacx-mark.svg must contain <g id=\"hacx-glyph\">");
}

// Centre-safe variant: scale the glyph about the SVG centre. 0.76 puts the
// white-pixel bounding box at roughly x/y 29%..77% of the canvas.
const maskable = source.replace(
  glyphOpen,
  '<g id="hacx-glyph" transform="translate(64 64) scale(0.76) translate(-64 -64)">',
);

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

import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const layoutUrl = new URL("../app/layout.tsx", import.meta.url);
const splashCssUrl = new URL("../app/x-splash.css", import.meta.url);
const markUrl = new URL("../components/hacx-mark.tsx", import.meta.url);
const markCssUrl = new URL("../app/hacx-mark.css", import.meta.url);

test("layout renders the Hacx-branded splash as the first body child", async () => {
  const source = await readFile(layoutUrl, "utf8");
  const mark = await readFile(markUrl, "utf8");
  assert.match(
    source,
    /<body>\s*<div id="hacx-splash" aria-hidden="true">/,
    "the splash must be the first child of <body> so it paints before hydration",
  );
  const start = source.indexOf('id="hacx-splash"'),
    end = source.indexOf("</body>", start);
  assert.notEqual(end, -1);
  const markup = source.slice(start, end);
  assert.match(markup, /<HacxX loader/);
  // The same two uncut Geist x parallelograms the PTR loader uses.
  assert.match(mark, /const SLASH = "M46 531H192L576 0H431Z"/);
  assert.match(mark, /const BACKSLASH = "M54 0H199L583 531H438Z"/);
  assert.doesNotMatch(markup, /hacx-splash-cover|hacx-splash-mark/);
  // Never the X logo, in any form.
  assert.doesNotMatch(markup, /M18\.244 2\.25h3\.308/i);
  assert.doesNotMatch(markup, /x-logo|X logo|twitter/i);
});

test("splash CSS is standalone-only with a 1.62s hard cap and a 150ms opacity fade", async () => {
  const css = await readFile(splashCssUrl, "utf8");
  const markCss = await readFile(markCssUrl, "utf8");
  assert.match(css, /#hacx-splash\s*\{[^}]*display:\s*none/);
  assert.match(css, /@media \(display-mode: standalone\)/);
  assert.match(css, /animation:\s*hacx-splash-cap 1\.62s linear forwards/);
  assert.match(css, /@keyframes hacx-splash-cap/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /transition: opacity 150ms linear/);
  assert.doesNotMatch(css, /hacx-splash-zoom|scale\(40\)/);
  assert.match(css, /width:\s*114px/, "matches Android dp splash glyph (~97.2px across 537/630 viewBox)");
  assert.match(css, /max-width:\s*34vw/);
  assert.doesNotMatch(css, /stroke-dash|scale\(1\.6\)/, "no stroke draw and no fading watermark zoom-out");
  // Reuse the PTR fill loop rather than a copied keyframe.
  assert.match(markCss, /#hacx-splash \.hacx-mark \.hacx-clip-slash/);
  assert.match(markCss, /animation: hacx-x-slash 490ms/);
  assert.match(markCss, /animation: hacx-x-backslash 490ms/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const layoutUrl = new URL("../app/layout.tsx", import.meta.url);
const splashCssUrl = new URL("../app/x-splash.css", import.meta.url);

test("layout renders the Hacx-branded splash as the first body child", async () => {
  const source = await readFile(layoutUrl, "utf8");
  assert.match(
    source,
    /<body>\s*<div id="hacx-splash" aria-hidden="true">/,
    "the splash must be the first child of <body> so it paints before hydration",
  );
  const start = source.indexOf('id="hacx-splash"'),
    end = source.indexOf("</body>", start);
  assert.notEqual(end, -1);
  const markup = source.slice(start, end);
  // The same two uncut Geist x parallelograms as public/favicon.svg.
  assert.match(markup, /M46 0H192L576 531H431Z/);
  assert.match(markup, /M54 531H199L583 0H438Z/);

  // X-style mask reveal: an evenodd cover with a tile-shaped hole over the mark.
  assert.match(markup, /className="hacx-splash-cover" fillRule="evenodd"/);
  assert.match(markup, /className="hacx-splash-mark"/);
  // Never the X logo, in any form.
  assert.doesNotMatch(markup, /M18\.244 2\.25h3\.308/i);
  assert.doesNotMatch(markup, /x-logo|X logo|twitter/i);
});

test("splash CSS is standalone-only with a 1.2s hard cap and a transform-only 400ms zoom reveal", async () => {
  const css = await readFile(splashCssUrl, "utf8");
  assert.match(css, /#hacx-splash\s*\{[^}]*display:\s*none/);
  assert.match(css, /@media \(display-mode: standalone\)/);
  assert.match(css, /animation:\s*hacx-splash-cap 1\.2s linear forwards/);
  assert.match(css, /@keyframes hacx-splash-cap/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /hacx-splash-zoom 400ms var\(--ease-in-out\)/);
  assert.match(css, /width:\s*clamp\(64px, 20vw, 96px\)/, "logo is ~20% of a phone's width, like X");
  assert.doesNotMatch(css, /stroke-dash|scale\(1\.6\)/, "no stroke draw and no fading watermark zoom-out");
});

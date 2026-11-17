import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Node runs the unit tests as plain .ts files, but Avatar lives in a .tsx file
// with JSX and the "@/..." alias. Bundle it once with esbuild (already a Vite
// dependency, so no new package) and render it with react-dom/server.
async function loadAvatar() {
  const result = await build({
    stdin: {
      contents: `export { Avatar } from "./components/common.tsx";
export { createElement } from "react";
export { renderToStaticMarkup } from "react-dom/server";`,
      resolveDir: root,
      loader: "tsx",
      sourcefile: "avatar-entry.tsx",
    },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    alias: { "@": root },
    logLevel: "silent",
    // The bundled CJS interop needs a real require base; a data: URL has none.
    banner: {
      js: `import { createRequire as __cr } from "node:module"; const require = __cr(${JSON.stringify(root + "/noop.js")});`,
    },
  });
  const code = result.outputFiles![0].text;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`) as Promise<{
    Avatar: (props: { name?: string; size?: number; onClick?: () => void }) => unknown;
    createElement: (type: unknown, props?: unknown, ...children: unknown[]) => unknown;
    renderToStaticMarkup: (element: unknown) => string;
  }>;
}

// useId gives every instance unique gradient ids. Strip those so the comparison
// checks only the name-derived visuals (hue, highlight, blob, colours).
function withoutInstanceIds(markup: string) {
  return markup
    .replace(/(id=")[^"]+(-(?:base|spec|rim)")/g, "$1ID$2")
    .replace(/url\(#[^)]+\)/g, "url(#ID)");
}

test("the same username renders identical orb visuals, different names do not", async () => {
  const m = await loadAvatar();
  const render = (name: string) =>
    withoutInstanceIds(
      m.renderToStaticMarkup(m.createElement(m.Avatar, { name })),
    );
  assert.equal(render("pcomp"), render("pcomp"));
  assert.notEqual(render("pcomp"), render("craigmart"));
});

test("orb avatars use distinct hues, gradients and no letter text", async () => {
  const m = await loadAvatar();
  const markup = (name: string) =>
    m.renderToStaticMarkup(m.createElement(m.Avatar, { name }));
  const first = markup("pcomp"),
    second = markup("craigmart");
  const hue = (source: string) => Number(source.match(/--hue:(\d+)/)?.[1]);
  assert.ok(Number.isInteger(hue(first)));
  assert.notEqual(hue(first), hue(second), "different names derive different hues");

  for (const source of [first, second]) {
    assert.match(source, /<svg/, "an inline SVG is rendered");
    assert.match(source, /radialGradient/, "glossy sphere gradient");
    assert.match(source, /linearGradient/, "bottom-rim reflected light");
    assert.match(source, /<ellipse/, "specular highlight and rim light");
    assert.doesNotMatch(source, /<text[\s>]/i, "no SVG text element");
    assert.equal(source.replace(/<[^>]*>/g, "").trim(), "", "no letter text nodes");
    assert.doesNotMatch(source, /<filter|filter=/, "no blur/filter layers");
  }
});

test("gradient ids are unique per instance and a click keeps the accessible name", async () => {
  const m = await loadAvatar();
  const list = m.renderToStaticMarkup(
    m.createElement(
      "div",
      null,
      m.createElement(m.Avatar, { name: "alice" }),
      m.createElement(m.Avatar, { name: "alice" }),
    ),
  );
  const ids = [...list.matchAll(/id="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(ids.length >= 6, "each orb has three gradient defs");
  assert.equal(new Set(ids).size, ids.length, "no id collisions in a list");

  const button = m.renderToStaticMarkup(
    m.createElement(m.Avatar, { name: "alice", onClick: () => {} }),
  );
  assert.match(button, /^<button/);
  assert.match(button, /aria-label="View alice(?:&#x27;|')s profile"/);
});

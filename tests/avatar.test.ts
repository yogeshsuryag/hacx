import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const marblesDefinition = JSON.parse(
  readFileSync(
    resolve(root, "node_modules/@dicebear/styles/dist/marbles.min.json"),
    "utf8",
  ),
);
const TOP_VARIANTS = Object.keys(marblesDefinition.components.top.variants) as string[];

type AvatarModule = {
  Avatar: (props: { name?: string; size?: number; onClick?: () => void }) => unknown;
  marbleSvg: (seed: string) => string;
  createElement: (type: unknown, props?: unknown, ...children: unknown[]) => unknown;
  renderToStaticMarkup: (element: unknown) => string;
};

// Node runs the unit tests as plain .ts files, but Avatar lives in a .tsx file
// with JSX, an import attribute and the "@/..." alias. Bundle it once with
// esbuild (already a Vite dependency, so no new package) and render with
// react-dom/server. The real DiceBear validators are used here, so the options
// are validated even though the browser bundle stubs them.
async function loadAvatar(): Promise<AvatarModule> {
  const result = await build({
    stdin: {
      contents: `export { Avatar, marbleSvg } from "./components/common.tsx";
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
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`) as Promise<AvatarModule>;
}

// Per-instance ids are prefixed with useId, so normalise them before comparing
// the markup of two otherwise identical avatars.
function withoutInstanceIds(markup: string) {
  return markup
    .replace(/id="[^"]+"/g, 'id="ID"')
    .replace(/url\(#[^)]+\)/g, "url(#ID)")
    .replace(/href="#[^"]+"/g, 'href="#ID"');
}

function render(m: AvatarModule, name: string) {
  return m.renderToStaticMarkup(m.createElement(m.Avatar, { name }));
}

test("the same username renders an identical marble, different names do not", async () => {
  const m = await loadAvatar();
  assert.equal(m.marbleSvg("pcomp"), m.marbleSvg("pcomp"));
  assert.notEqual(m.marbleSvg("pcomp"), m.marbleSvg("craigmart"));
  assert.equal(withoutInstanceIds(render(m, "pcomp")), withoutInstanceIds(render(m, "pcomp")));
  assert.notEqual(withoutInstanceIds(render(m, "pcomp")), withoutInstanceIds(render(m, "craigmart")));
});

test("Marbles generation has no top variant, no text, and no generator markup", async () => {
  const m = await loadAvatar();
  for (const seed of ["pcomp", "craigmart", "alice", "hn", "a", "1", "user-42"]) {
    const svg = m.marbleSvg(seed);
    assert.match(svg, /^<svg /);
    assert.doesNotMatch(svg, /<!--/, "generator comment stripped");
    assert.doesNotMatch(svg, /<metadata/, "metadata block stripped");
    assert.doesNotMatch(svg, /<text[\s>]/i, "no SVG text element");
    assert.equal(svg.replace(/<[^>]*>/g, "").trim(), "", "no letter text nodes");
    for (const variant of TOP_VARIANTS) {
      assert.doesNotMatch(
        svg,
        new RegExp(`top-${variant}-`),
        `top variant ${variant} is never drawn`,
      );
    }
    assert.doesNotMatch(svg, /\bid="top-/, "no top component id");
  }
  assert.ok(TOP_VARIANTS.length > 0, "checked the real Marbles top variants");
});

test("the inline marble is decorative and lives in the avatar span", async () => {
  const m = await loadAvatar();
  for (const name of ["pcomp", "craigmart"]) {
    const source = render(m, name);
    assert.match(source, /^<span class="avatar"/, "existing avatar frame kept");
    assert.match(
      source,
      /<span class="avatar-marble" aria-hidden="true"><svg/,
      "decorative span wraps the inline SVG",
    );
    assert.doesNotMatch(source, /<title[\s>]/i, "no SVG title text");
  }
});

test("svg ids are unique per instance and a click keeps the accessible name", async () => {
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
  assert.ok(ids.length >= 6, "each marble carries several ids");
  assert.equal(new Set(ids).size, ids.length, "no id collisions in a list");
  const refs = [...list.matchAll(/(?:url\(#|href="#)([^)"]+)/g)].map((match) => match[1]);
  assert.ok(refs.length > 0, "marble references its defs");
  for (const ref of refs) assert.ok(ids.includes(ref), `dangling id reference ${ref}`);
  assert.equal((list.match(/class="avatar-marble" aria-hidden="true"/g) || []).length, 2, "both SVGs are decorative");

  const button = m.renderToStaticMarkup(
    m.createElement(m.Avatar, { name: "alice", onClick: () => {} }),
  );
  assert.match(button, /^<button/);
  assert.match(button, /aria-label="View alice(?:&#x27;|')s profile"/);
});

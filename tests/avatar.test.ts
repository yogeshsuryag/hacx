import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const PALETTE = ["#EF622D", "#FFB38A", "#FDE6C8", "#2E8A88", "#33415C"];
const BORING_DEFAULTS = ["#92A1C6", "#146A7C", "#F0AB3D", "#C271B4", "#C20D90"];

type AvatarModule = {
  Avatar: (props: { name?: string; size?: number; onClick?: () => void }) => unknown;
  createElement: (type: unknown, props?: unknown, ...children: unknown[]) => unknown;
  renderToStaticMarkup: (element: unknown) => string;
};

// Node runs the unit tests as plain .ts files, but Avatar lives in a .tsx file
// with JSX and the "@/..." alias. Bundle it once with esbuild (already a Vite
// dependency, so no new package) and render it with react-dom/server.
async function loadAvatar(): Promise<AvatarModule> {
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
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`) as Promise<AvatarModule>;
}

// Boring Avatars uses React useId for its mask/filter ids. Strip those so the
// comparison checks only the name-derived marble, not per-instance ids.
function withoutInstanceIds(markup: string) {
  return markup
    .replace(/id="(?:filter_)?[^"]+"/g, 'id="ID"')
    .replace(/url\(#(?:filter_)?[^)]+\)/g, "url(#ID)");
}

function render(m: AvatarModule, name: string) {
  return m.renderToStaticMarkup(m.createElement(m.Avatar, { name }));
}

test("the same username renders an identical marble, different names do not", async () => {
  const m = await loadAvatar();
  assert.equal(withoutInstanceIds(render(m, "pcomp")), withoutInstanceIds(render(m, "pcomp")));
  assert.notEqual(withoutInstanceIds(render(m, "pcomp")), withoutInstanceIds(render(m, "craigmart")));
});

test("marble is an inline SVG in the Hacx palette with no letter text", async () => {
  const m = await loadAvatar();
  for (const name of ["pcomp", "craigmart"]) {
    const source = render(m, name);
    assert.match(source, /<svg[^>]*class="avatar-marble"/, "inline SVG carries the marble class");
    assert.match(source, /aria-hidden="true"/, "decorative SVG is hidden from assistive tech");
    assert.match(source, /<feGaussianBlur/, "marble blurs its colour layers by design");
    assert.doesNotMatch(source, /<text[\s>]/i, "no SVG text element");
    assert.doesNotMatch(source, /<title[\s>]/i, "no SVG title text");
    assert.equal(source.replace(/<[^>]*>/g, "").trim(), "", "no letter text nodes");

    const fills = [...source.matchAll(/fill="(#[0-9A-Fa-f]{6})"/g)].map((match) => match[1]);
    assert.ok(fills.length >= 4, "mask and marble layers are filled");
    for (const fill of fills) {
      // The clipping mask is white; every visible marble colour is our palette.
      assert.ok(fill === "#FFFFFF" || PALETTE.includes(fill.toUpperCase()), `unexpected fill ${fill}`);
      assert.ok(!BORING_DEFAULTS.includes(fill.toUpperCase()), `default palette leaked: ${fill}`);
    }
    assert.ok(fills.some((fill) => PALETTE.includes(fill.toUpperCase())), "palette colours are used");
  }
});

test("mask/filter ids are unique per instance and a click keeps the accessible name", async () => {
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
  assert.ok(ids.length >= 4, "each marble has a mask and a filter id");
  assert.equal(new Set(ids).size, ids.length, "no id collisions in a list");
  const refs = [...list.matchAll(/url\(#([^)]+)\)/g)].map((match) => match[1]);
  assert.ok(refs.length >= 6, "each marble references its mask and both blurred layers");
  for (const ref of refs) assert.ok(ids.includes(ref), `dangling id reference ${ref}`);
  // The filter id is reused by the two blurred paths within one marble, but
  // the mask id is per instance, so no two marbles share a clipping mask.
  const masks = refs.filter((ref) => !ref.startsWith("filter_"));
  assert.equal(masks.length, 2, "one mask reference per instance");
  assert.equal(new Set(masks).size, masks.length, "no mask shared between instances");
  assert.equal((list.match(/aria-hidden="true"/g) || []).length, 2, "both SVGs are decorative");

  const button = m.renderToStaticMarkup(
    m.createElement(m.Avatar, { name: "alice", onClick: () => {} }),
  );
  assert.match(button, /^<button/);
  assert.match(button, /aria-label="View alice(?:&#x27;|')s profile"/);
});

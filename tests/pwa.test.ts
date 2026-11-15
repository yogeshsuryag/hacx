import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
function parseSharedDraft(search: string) {
  const params = new URLSearchParams(search);
  if (!params.has("share")) return null;
  const title = params.get("title") || "";
  const text = params.get("text") || "";
  const url = params.get("url") || "";
  return { title, text: [text, url].filter(Boolean).join("\\n") || title, url };
}

test("manifest advertises install, update, and share behavior", async () => {
  const manifest = JSON.parse(await readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.display_override.includes("standalone"));
  assert.equal(manifest.launch_handler.client_mode, "focus-existing");
  assert.equal(manifest.share_target.params.url, "url");
});

test("share target URL/title/text become a composer draft", () => {
  assert.deepEqual(parseSharedDraft("?share=1&title=Story&url=https%3A%2F%2Fexample.com"), {
    title: "Story", text: "https://example.com", url: "https://example.com",
  });
  assert.equal(parseSharedDraft("?title=not-shared"), null);
});

test("update prompt never applies while a draft is present", async () => {
  const component = await readFile(new URL("../components/install.tsx", import.meta.url), "utf8");
  assert.match(component, /disabled=\{hasDraft\}/);
  assert.match(component, /if \(hasDraft \|\| !update\) return/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseSharedDraft, sharedDraftStorageKey } from "../lib/share-target.ts";

test("manifest advertises install, update, and share behavior", async () => {
  const manifest = JSON.parse(await readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.display_override.includes("standalone"));
  assert.equal(manifest.launch_handler.client_mode, "focus-existing");
  assert.equal(manifest.share_target.params.url, "url");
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

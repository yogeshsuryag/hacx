import { test } from "node:test";
import assert from "node:assert/strict";
import { addHighlight, createAnchorFromOffsets, highlightsStorageKey, loadHighlights, parseHighlights, removeHighlight, resolveAnchor, safeHighlightUrl, storyHighlights, updateHighlightNote, type StorageLike } from "../lib/reader-highlights.ts";

function memStorage(): StorageLike {
  const data = new Map<string, string>();
  return { getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
}
test("isolates highlights privately per account and guest", () => {
  const store = memStorage();
  assert.notEqual(highlightsStorageKey(null), highlightsStorageKey("alice"));
  assert.notEqual(highlightsStorageKey("alice"), highlightsStorageKey("bob"));
  const a = createAnchorFromOffsets("Alpha beta gamma delta", 6, 16)!;
  assert.equal(addHighlight("alice", { storyId: 10, title: "T", anchor: a }, store).ok, true);
  assert.equal(loadHighlights("alice", store).length, 1);
  assert.equal(loadHighlights("bob", store).length, 0);
  assert.equal(loadHighlights(null, store).length, 0);
});
test("deduplicates matching selections, updates notes, and removes entries", () => {
  const store = memStorage(), a = createAnchorFromOffsets("One two three four", 4, 13)!;
  const first = addHighlight("alice", { storyId: 7, title: "Story", url: "https://example.com/a", anchor: a, note: "v1" }, store, 100);
  const dup = addHighlight("alice", { storyId: 7, title: "Story", anchor: a, note: "v2" }, store, 200);
  assert.equal(dup.items.length, 1); assert.equal(dup.highlight?.id, first.highlight?.id); assert.equal(dup.highlight?.note, "v2");
  const edited = updateHighlightNote("alice", dup.highlight!.id, "edited", store, 300);
  assert.equal(edited.ok, true); assert.equal(storyHighlights(edited.items, 7)[0]?.note, "edited");
  assert.equal(removeHighlight("alice", dup.highlight!.id, store).items.length, 0);
  assert.equal(removeHighlight("alice", "missing", store).ok, false);
});
test("resolves anchors across shifted offsets, duplicate phrases, and whitespace edits", () => {
  const base = "Intro. The quick brown fox jumps. Middle. The quick brown fox sleeps. End.";
  const anchor = createAnchorFromOffsets(base, 42, 61)!, shifted = `Banner added here!\n\n${base}`;
  const found = resolveAnchor(shifted, anchor);
  assert.ok(found); assert.equal(shifted.slice(found.start, found.end), "The quick brown fox"); assert.equal(found.match, "context");
  assert.equal(shifted.slice(found.end, found.end + 7), " sleeps");
  const reformatted = "Banner\nThe  quick\nbrown   fox sleeps.", norm = resolveAnchor(reformatted, anchor);
  assert.ok(norm); assert.equal(norm.match, "normalized"); assert.equal(reformatted.slice(norm.start, norm.end), "The  quick\nbrown   fox");
  assert.equal(resolveAnchor("Unrelated article text.", anchor), null);
});
test("rejects unsafe URLs, malformed entries, and handles storage failures", () => {
  assert.equal(safeHighlightUrl("javascript:alert(1)"), undefined);
  assert.equal(safeHighlightUrl("data:text/html,<b>x</b>"), undefined);
  assert.equal(safeHighlightUrl("https://user:pass@example.com"), undefined);
  assert.equal(safeHighlightUrl("https://example.com/post"), "https://example.com/post");
  const parsed = parseHighlights([
    { id: "ok", storyId: 1, title: "<b>Title</b>", url: "javascript:bad", anchor: { exact: "<script>x</script>", prefix: "", suffix: "", start: 0 }, note: "n", created: 1, updated: 1, extra: "drop" },
    { id: "bad", storyId: -5, title: "x", anchor: { exact: "hi", prefix: "", suffix: "", start: 0 }, note: "", created: 1, updated: 1 },
  ]);
  assert.equal(parsed.length, 1); assert.equal(parsed[0].url, undefined); assert.equal("extra" in parsed[0], false);
  const broken: StorageLike = { getItem: () => "{bad", setItem: () => { throw new Error("quota"); } };
  assert.deepEqual(loadHighlights("alice", broken), []);
  assert.equal(addHighlight("alice", { storyId: 1, title: "T", anchor: { exact: "hi", prefix: "", suffix: "", start: 0 } }, broken).ok, false);
});

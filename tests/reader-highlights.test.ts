import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addHighlight,
  anchorFromSelection,
  cleanArticleAuthor,
  createAnchorFromOffsets,
  findContentRoot,
  highlightsStorageKey,
  loadHighlights,
  parseHighlights,
  removeHighlight,
  resolveAnchor,
  safeHighlightUrl,
  selectionBarPosition,
  storyHighlights,
  updateHighlightNote,
  type StorageLike,
} from "../lib/reader-highlights.ts";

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
  assert.equal(loadHighlights("alice", null).length, 0);
  assert.equal(addHighlight("alice", { storyId: 1, title: "T", anchor: { exact: "hi", prefix: "", suffix: "", start: 0 } }, null).ok, false);
});
test("sanitizes article authors without allowing URLs or source hostnames", () => {
  assert.equal(cleanArticleAuthor("  Paul   Graham ", "https://paulgraham.com/essay.html"), "Paul Graham");
  assert.equal(cleanArticleAuthor("https://paulgraham.com/about", "https://paulgraham.com/essay.html"), undefined);
  assert.equal(cleanArticleAuthor("paulgraham.com", "https://www.paulgraham.com/essay.html"), undefined);
  assert.equal(cleanArticleAuthor("@www.paulgraham.com", "https://paulgraham.com/essay.html"), undefined);
  assert.equal(cleanArticleAuthor("   ", "https://example.com"), undefined);
  assert.equal(cleanArticleAuthor(undefined, "https://example.com"), undefined);
  assert.equal(cleanArticleAuthor("Ada Lovelace", undefined), "Ada Lovelace");
  assert.equal(cleanArticleAuthor("A".repeat(150)), "A".repeat(120));
});
test("findContentRoot excludes .reader-article chrome until .reader-content mounts", () => {
  const body = { classList: { contains: (c: string) => c === "reader-content" }, querySelector: () => null } as unknown as HTMLElement;
  const articleWithBody = { classList: { contains: (c: string) => c === "reader-article" }, querySelector: (s: string) => (s === ".reader-content" ? body : null) } as unknown as HTMLElement;
  const articleLoading = { classList: { contains: (c: string) => c === "reader-article" }, querySelector: () => null } as unknown as HTMLElement;
  const plain = { classList: { contains: () => false }, querySelector: () => null } as unknown as HTMLElement;
  assert.equal(findContentRoot(null), null);
  assert.equal(findContentRoot(body), body);
  assert.equal(findContentRoot(articleWithBody), body);
  assert.equal(findContentRoot(articleLoading), null);
  assert.equal(findContentRoot(plain), plain);
});
test("clamps floating selection bar inside 320px viewports and adapts to touch/visualViewport", () => {
  const edgeLeft = selectionBarPosition(
    { left: 4, top: 200, right: 24, bottom: 220, width: 20, height: 20 },
    { viewportWidth: 320, viewportHeight: 568, headerBottom: 56, barWidth: 216, barHeight: 52, coarse: false },
  );
  assert.equal(edgeLeft.left, 116);
  assert.equal(edgeLeft.top, 138);

  const edgeRight = selectionBarPosition(
    { left: 300, top: 70, right: 318, bottom: 90, width: 18, height: 20 },
    { viewportWidth: 320, viewportHeight: 568, headerBottom: 56, barWidth: 216, barHeight: 52, coarse: false },
  );
  assert.equal(edgeRight.left, 204);
  assert.equal(edgeRight.top, 100);

  const iosTouch = selectionBarPosition(
    { left: 100, top: 180, right: 220, bottom: 240, width: 120, height: 60 },
    { viewportWidth: 320, viewportHeight: 568, headerBottom: 56, offsetTop: 20, barWidth: 216, barHeight: 52, coarse: true, firstTop: 180, lastBottom: 240 },
  );
  assert.equal(iosTouch.left, 160);
  assert.equal(iosTouch.top, 264);

  const iosNearBottom = selectionBarPosition(
    { left: 100, top: 440, right: 220, bottom: 500, width: 120, height: 60 },
    { viewportWidth: 320, viewportHeight: 520, headerBottom: 56, barWidth: 216, barHeight: 52, coarse: true, firstTop: 440, lastBottom: 500 },
  );
  assert.equal(iosNearBottom.top, 372);
});
test("anchorFromSelection rejects selections touching excluded end elements or empty ranges", () => {
  assert.equal(anchorFromSelection({} as HTMLElement, null), null);
  assert.equal(anchorFromSelection({} as HTMLElement, { isCollapsed: true, rangeCount: 1 } as Selection), null);
  const startNode = { nodeType: 1, isContentEditable: false, closest: () => null } as unknown as Element;
  const endNode = { nodeType: 1, isContentEditable: false, closest: (sel: string) => (sel.includes("button") ? {} : null) } as unknown as Element;
  const range = { startContainer: startNode, endContainer: endNode, commonAncestorContainer: startNode };
  const container = { contains: () => true } as unknown as HTMLElement;
  const selection = { isCollapsed: false, rangeCount: 1, getRangeAt: () => range } as unknown as Selection;
  assert.equal(anchorFromSelection(container, selection), null);
});

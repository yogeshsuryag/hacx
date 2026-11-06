import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeRetainedItems, refreshRetainedItems, remainingIds } from "../lib/retained-items.ts";

test("a refreshed head updates metadata without replacing loaded pages or reading order", () => {
  const loaded = [1, 2, 3, 4].map(id => ({ id, score: 1 }));
  const fresh = [{ id: 5, score: 2 }, { id: 2, score: 8 }, { id: 1, score: 9 }];
  assert.deepEqual(refreshRetainedItems(loaded, fresh), [
    { id: 1, score: 9 }, { id: 2, score: 8 }, { id: 3, score: 1 }, { id: 4, score: 1 },
  ]);
  assert.equal(loaded[0].score, 1);
});

test("overlapping pages and repeated refreshes retain one row per item", () => {
  const merged = mergeRetainedItems([{ id: 1, text: "old" }, { id: 2, text: "loaded" }], [
    { id: 3, text: "new" }, { id: 1, text: "edited" }, { id: 3, text: "latest" },
  ]);
  assert.deepEqual(merged, [{ id: 1, text: "edited" }, { id: 2, text: "loaded" }, { id: 3, text: "latest" }]);
  assert.deepEqual(mergeRetainedItems(merged, merged), merged);
});

test("insertions and removals cannot skip unrequested replies or repeat hidden records", () => {
  const requested = [10, 11, 12]; // 11 was requested but hidden upstream.
  assert.deepEqual(remainingIds([20, 10, 12, 13, 13, 14], requested), [20, 13, 14]);
  assert.deepEqual(remainingIds([20, 10, 12, 13, 14], [...requested, 20]), [13, 14]);
  assert.deepEqual(remainingIds(undefined, requested), []);
});

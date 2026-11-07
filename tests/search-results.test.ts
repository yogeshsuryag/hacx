import assert from "node:assert/strict";
import test from "node:test";
import type { Item } from "../lib/hn.ts";
import { canonicalSearchResults } from "../lib/search-results.ts";

const story = (id: number, fields: Partial<Item> = {}): Item => ({
  id, type: "story", time: 100, by: "canonical-author", title: "Canonical title",
  text: "Canonical wording", score: 7, ...fields,
});

 test("canonical fields win and results preserve first-hit order with bounded deduplicated loads", async () => {
  const calls: number[][] = [];
  const results = await canonicalSearchResults([
    { objectID: "2", author: "stale", title: "stale", comment_text: "stale" },
    { objectID: "1", author: "stale", story_text: "stale" },
    { objectID: "2", author: "duplicate" },
  ], async (ids) => {
    calls.push(ids);
    return ids.map((id) => story(id, { time: id, by: `canonical-${id}`, title: `title-${id}`, text: `text-${id}`, score: id }));
  });

  assert.deepEqual(results.map((item) => item.id), [2, 1]);
  assert.deepEqual(calls, [[2, 1]]);
  assert.deepEqual(results[0], story(2, { time: 2, by: "canonical-2", title: "title-2", text: "text-2", score: 2 }));
});

test("omits missing, dead and deleted canonical records and rejects malformed IDs", async () => {
  let requested: number[] = [];
  const results = await canonicalSearchResults([
    { objectID: "10" }, { objectID: "11" }, { objectID: "12" },
    { objectID: "not-an-id" }, { objectID: "0" }, { objectID: "9007199254740992" },
    { objectID: 13 },
  ], async (ids) => {
    requested = ids;
    return [story(11, { dead: true }), story(12, { deleted: true })];
  });
  assert.deepEqual(requested, [10, 11, 12]);
  assert.deepEqual(results, []);
});

test("uses canonical parent context for comments without replacing comment fields", async () => {
  const calls: number[][] = [];
  const comment: Item = {
    id: 20, type: "comment", by: "real-author", text: "real comment",
    time: 200, score: 3, parent: 4,
  };
  const parentComment: Item = { id: 4, type: "comment", time: 150, parent: 3 };
  const results = await canonicalSearchResults([
    { objectID: "20", author: "stale-author", comment_text: "stale", story_title: "stale title", parent_id: 99 },
  ], async (ids) => {
    calls.push(ids);
    if (ids[0] === 20) return [comment];
    if (ids[0] === 4) return [parentComment];
    return [story(3, { title: "Real discussion" })];
  });
  assert.deepEqual(calls, [[20], [4], [3]]);
  assert.deepEqual(results, [{ ...comment, title: "Real discussion" }]);
});

test("canonical source failures propagate rather than returning stale hit data", async () => {
  await assert.rejects(
    canonicalSearchResults([{ objectID: "1", title: "stale" }], async () => {
      throw new Error("canonical source unavailable");
    }),
    /canonical source unavailable/,
  );
});

test("limits hit hydration to the existing 24-result page", async () => {
  let requested: number[] = [];
  const hits = Array.from({ length: 30 }, (_, index) => ({ objectID: String(index + 1) }));
  const results = await canonicalSearchResults(hits, async (ids) => {
    requested = ids;
    return ids.map((id) => story(id));
  });
  assert.equal(requested.length, 24);
  assert.deepEqual(results.map((item) => item.id), Array.from({ length: 24 }, (_, index) => index + 1));
});

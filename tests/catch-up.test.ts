import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCatchUp, normalizeStoryUrl } from "../lib/catch-up.ts";
import type { Item } from "../lib/hn.ts";

const story = (overrides: Partial<Item> & Pick<Item, "id" | "time">): Item => ({
  type: "story", title: `Story ${overrides.id}`, score: 10, descendants: 0, ...overrides,
});

test("normalizeStoryUrl canonicalizes duplicates while preserving meaningful query params", () => {
  assert.equal(normalizeStoryUrl("http://www.Example.com/post/?utm_source=hn&b=2&fbclid=x&a=1#comments"), "https://example.com/post?a=1&b=2");
  assert.equal(normalizeStoryUrl("https://example.com/post?a=1&b=2"), "https://example.com/post?a=1&b=2");
  assert.notEqual(normalizeStoryUrl("https://news.ycombinator.com/item?id=1"), normalizeStoryUrl("https://news.ycombinator.com/item?id=2"));
  assert.equal(normalizeStoryUrl("https://example.com"), "https://example.com/");
  assert.equal(normalizeStoryUrl("javascript:alert(1)"), null);
  assert.equal(normalizeStoryUrl("https://user:pass@example.com/a"), null);
});

test("buildCatchUp filters by time, type, moderation flags and handles empty results", () => {
  const empty = buildCatchUp([story({ id: 1, time: 1000, score: 90 })], { since: 1000 });
  assert.deepEqual({ total: empty.totalItems, until: empty.until, dups: empty.duplicateCount, g: empty.groups, all: empty.allGroups }, { total: 0, until: 1000, dups: 0, g: [], all: [] });

  const result = buildCatchUp([
    story({ id: 1, time: 1000, score: 90 }),
    story({ id: 2, time: 1050, dead: true, score: 500 }),
    story({ id: 3, time: 1060, deleted: true, score: 500 }),
    story({ id: 4, time: 1070, type: "comment", score: 500 }),
    story({ id: 5, time: 1100, by: "alice", score: 20 }),
    story({ id: 5, time: 1200, by: "alice", score: 55, descendants: 8 }),
  ], { since: 1000 });
  assert.equal(result.totalItems, 1);
  assert.equal(result.until, 1200);
  assert.equal(result.groups[0].primary.score, 55);
  assert.equal(result.groups[0].primary.comments, 8);
});

test("buildCatchUp groups duplicates by normalized URL and preserves all discussions, authors, and links", () => {
  const result = buildCatchUp([
    story({ id: 10, time: 1100, by: "alice", title: "Original", url: "http://www.example.com/article/?utm_source=x#top", score: 40, descendants: 5 }),
    story({ id: 11, time: 1200, by: "bob", title: "Resubmit", url: "https://example.com/article", score: 85, descendants: 20 }),
    story({ id: 12, time: 1150, by: "carol", title: "Ask HN: local only", score: 95, descendants: 10 }),
    story({ id: 13, time: 1300, by: "dave", title: "Ask HN: second self", score: 5, descendants: 1 }),
  ], { since: 1000, limit: 2 });
  assert.equal(result.totalItems, 4);
  assert.equal(result.duplicateCount, 1);
  assert.equal(result.groups.length, 2);
  assert.equal(result.allGroups.length, 3);
  const grouped = result.groups[0];
  assert.equal(grouped.key, "https://example.com/article");
  assert.equal(grouped.primary.id, 11);
  assert.equal(grouped.duplicateCount, 1);
  assert.deepEqual(grouped.authors, ["bob", "alice"]);
  assert.deepEqual(grouped.items.map((item) => item.id), [11, 10]);
  assert.equal(grouped.items[0].url, "https://example.com/article");
  assert.equal(grouped.items[1].url, "http://www.example.com/article/?utm_source=x#top");
  assert.equal(grouped.items[0].discussionHref, "/feed?post=11");
  assert.equal(grouped.items[1].discussionHref, "/feed?post=10");
  assert.equal(result.groups[1].primary.id, 12);
  assert.equal(result.allGroups[2].primary.id, 13);
});

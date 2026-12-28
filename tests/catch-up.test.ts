import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCatchUp, normalizeStoryUrl } from "../lib/catch-up.ts";
import type { Item } from "../lib/hn.ts";

const story = (overrides: Partial<Item> & Pick<Item, "id" | "time">): Item => ({
  type: "story", title: `Story ${overrides.id}`, score: 10, descendants: 0, ...overrides,
});

test("normalizeStoryUrl canonicalizes duplicates while preserving meaningful query params", () => {
  assert.equal(normalizeStoryUrl("HTTP://WWW.Example.com:80/post///?UTM_SOURCE=hn&b=2&fbclid=x&gclid=y&ref=z&source=w&a=1#comments"), "https://example.com/post?a=1&b=2");
  assert.equal(normalizeStoryUrl("https://example.com./post/?a=1&b=2#"), "https://example.com/post?a=1&b=2");
  assert.equal(normalizeStoryUrl("https://example.com:443/post?tag=b&tag=a"), "https://example.com/post?tag=a&tag=b");
  assert.equal(normalizeStoryUrl("https://example.com:8080/post/"), "https://example.com:8080/post");
  assert.equal(normalizeStoryUrl("http://www.news.ycombinator.com/item?id=1"), "https://news.ycombinator.com/item?id=1");
  assert.notEqual(normalizeStoryUrl("https://news.ycombinator.com/item?id=1"), normalizeStoryUrl("https://news.ycombinator.com/item?id=2"));
  assert.equal(normalizeStoryUrl("https://example.com"), "https://example.com/");
  assert.equal(normalizeStoryUrl("javascript:alert(1)"), null);
  assert.equal(normalizeStoryUrl("data:text/html,hi"), null);
  assert.equal(normalizeStoryUrl("ftp://example.com/file"), null);
  assert.equal(normalizeStoryUrl("/relative/path"), null);
  assert.equal(normalizeStoryUrl("https://user@example.com/a"), null);
  assert.equal(normalizeStoryUrl("https://user:pass@example.com/a"), null);
  assert.equal(normalizeStoryUrl("   "), null);
  assert.equal(normalizeStoryUrl(undefined), null);
});

test("buildCatchUp filters by time, type, moderation flags and handles duplicate IDs", () => {
  const empty = buildCatchUp([story({ id: 1, time: 1000, score: 90 })], { since: 1000 });
  assert.deepEqual({ total: empty.totalItems, until: empty.until, dups: empty.duplicateCount, g: empty.groups, all: empty.allGroups }, { total: 0, until: 1000, dups: 0, g: [], all: [] });

  const result = buildCatchUp([
    story({ id: 0, time: 1100, score: 90 }),
    story({ id: -3, time: 1100, score: 90 }),
    story({ id: 1.5, time: 1100, score: 90 }),
    story({ id: 1, time: 1000, score: 90 }),
    story({ id: 2, time: 1050, dead: true, score: 500 }),
    story({ id: 2, time: 1050, score: 500 }),
    story({ id: 3, time: 1060, score: 500 }),
    story({ id: 3, time: 1070, deleted: true, score: 500 }),
    story({ id: 4, time: 1070, type: "comment", score: 500 }),
    story({ id: 5, time: 1100, by: "alice", score: 20 }),
    story({ id: 5, time: 1200, by: "alice", score: 55, descendants: 8 }),
    story({ id: 6, time: 1050, dead: true, score: 10 }),
    story({ id: 6, time: 1150, by: "erin", score: 12, descendants: undefined, kids: [90, 91] }),
    story({ id: 7, time: 1120, by: "  ", title: "   ", score: -5, descendants: 0, kids: [99] }),
    story({ id: 8, time: 1130, score: Number.NaN, descendants: 3.9 }),
    story({ id: 9, time: Number.NaN, score: 99 }),
  ], { since: 1000 });
  assert.equal(result.totalItems, 4);
  assert.equal(result.until, 1200);
  const byId = new Map(result.allGroups.map((g) => [g.primary.id, g.primary]));
  assert.equal(byId.get(5)?.score, 55);
  assert.equal(byId.get(5)?.comments, 8);
  assert.equal(byId.get(6)?.comments, 2);
  assert.equal(byId.get(7)?.title, "(untitled)");
  assert.equal(byId.get(7)?.by, null);
  assert.equal(byId.get(7)?.score, 0);
  assert.equal(byId.get(7)?.comments, 0);
  assert.equal(byId.get(8)?.score, 0);
  assert.equal(byId.get(8)?.comments, 3);
  assert.equal(byId.has(2), false);
  assert.equal(byId.has(3), false);
  assert.equal(buildCatchUp([story({ id: 20, time: 1100, type: "comment" })], { since: 1000, types: ["comment"] }).totalItems, 1);
  assert.equal(buildCatchUp([story({ id: 21, time: 1100 })], { since: 1000, types: [] }).totalItems, 0);
});

test("buildCatchUp handles invalid since/limit, unsafe URLs, and tie-breaking without mutating input", () => {
  const input = [
    story({ id: 30, time: 10, by: "alice", score: 50, descendants: 10, url: "javascript:alert(1)" }),
    story({ id: 31, time: 10, by: "bob", score: 50, descendants: 10, url: "javascript:alert(1)" }),
    story({ id: 32, time: 20, by: "carol", score: 50, descendants: 10 }),
  ];
  const snapshot = JSON.stringify(input);
  const clamped = buildCatchUp(input, { since: Number.NaN, limit: -2 });
  assert.equal(clamped.since, 0);
  assert.equal(clamped.groups.length, 0);
  assert.equal(clamped.allGroups.length, 3);
  assert.equal(clamped.duplicateCount, 0);
  assert.deepEqual(clamped.allGroups.map((g) => g.primary.id), [32, 30, 31]);
  assert.equal(clamped.allGroups[1].primary.url, null);
  assert.equal(clamped.allGroups[1].primary.domain, null);
  assert.equal(JSON.stringify(input), snapshot);
});

test("buildCatchUp groups duplicates by normalized URL and preserves all discussions, authors, and links", () => {
  const result = buildCatchUp([
    story({ id: 10, time: 1100, by: "alice", title: "Original", url: "http://www.example.com/article/?utm_source=x#top", score: 40, descendants: 5 }),
    story({ id: 11, time: 1200, by: "bob", title: "Resubmit", url: "https://example.com/article", score: 85, descendants: 20 }),
    story({ id: 14, time: 1250, title: "Third", url: "https://example.com/article/?fbclid=1", score: 10, descendants: 2 }),
    story({ id: 12, time: 1150, by: "carol", title: "Ask HN: local only", score: 95, descendants: 10 }),
    story({ id: 13, time: 1300, by: "dave", title: "Ask HN: second self", score: 5, descendants: 1 }),
  ], { since: 1000, limit: 2 });
  assert.equal(result.totalItems, 5);
  assert.equal(result.duplicateCount, 2);
  assert.equal(result.groups.length, 2);
  assert.equal(result.allGroups.length, 3);
  const grouped = result.groups[0];
  assert.equal(grouped.key, "https://example.com/article");
  assert.equal(grouped.primary.id, 11);
  assert.equal(grouped.duplicateCount, 2);
  assert.equal(grouped.totalScore, 135);
  assert.equal(grouped.totalComments, 27);
  assert.equal(grouped.latestTime, 1250);
  assert.deepEqual(grouped.authors, ["bob", "alice"]);
  assert.deepEqual(grouped.items.map((item) => item.id), [11, 10, 14]);
  assert.equal(grouped.items[0].url, "https://example.com/article");
  assert.equal(grouped.items[1].url, "http://www.example.com/article/?utm_source=x#top");
  assert.equal(grouped.items[2].url, "https://example.com/article/?fbclid=1");
  assert.deepEqual(grouped.items.map((item) => item.discussionHref), ["/feed?post=11", "/feed?post=10", "/feed?post=14"]);
  assert.equal(result.groups[1].primary.id, 12);
  assert.equal(result.allGroups[2].primary.id, 13);
});

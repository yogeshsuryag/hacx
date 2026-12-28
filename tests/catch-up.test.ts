import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CATCH_UP_MIN_AWAY_SEC,
  buildCatchUp,
  buildDismissRecord,
  catchUpStorageKey,
  isDismissedByRecord,
  latestStoryTime,
  normalizeStoryUrl,
  parseCatchUpRecord,
  readCatchUpRecord,
  resolveCatchUpVisit,
  sanitizeUnixSeconds,
  toUnixSeconds,
  writeCatchUpRecord,
  type CatchUpStorage,
} from "../lib/catch-up.ts";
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

const memoryStorage = (initial: Record<string, string> = {}): CatchUpStorage & { map: Map<string, string> } => {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
  };
};

test("catch-up time unit helpers reject milliseconds and isolate per-owner and guest keys", () => {
  assert.equal(toUnixSeconds(1_700_000_000_500), 1_700_000_000);
  assert.equal(toUnixSeconds(0), 0);
  assert.equal(toUnixSeconds(Number.NaN), 0);
  assert.equal(sanitizeUnixSeconds(1_700_000_000_000), 0);
  assert.equal(sanitizeUnixSeconds(1_700_000_000.9), 1_700_000_000);
  assert.equal(sanitizeUnixSeconds(-10), 0);
  assert.equal(catchUpStorageKey(undefined), "hacx-catch-up-v1:guest");
  assert.equal(catchUpStorageKey("   "), "hacx-catch-up-v1:guest");
  assert.notEqual(catchUpStorageKey("guest"), catchUpStorageKey(undefined));
  assert.equal(catchUpStorageKey("Alice"), catchUpStorageKey(" alice "));
  assert.notEqual(catchUpStorageKey("alice"), catchUpStorageKey("bob"));

  const msItem = story({ id: 99, time: 1_700_000_000_000, score: 500 });
  assert.equal(buildCatchUp([msItem], { since: 1_700_000_000 }).totalItems, 0);
  assert.equal(latestStoryTime([msItem]), 0);
});

test("parse/read/write catch-up records handle corrupt and throwing storage safely", () => {
  assert.equal(parseCatchUpRecord(null), null);
  assert.equal(parseCatchUpRecord("{bad"), null);
  assert.equal(parseCatchUpRecord(JSON.stringify({ v: 2, lastVisit: 1000 })), null);
  assert.equal(parseCatchUpRecord(JSON.stringify({ v: 1, lastVisit: 1_700_000_000_000 })), null);
  assert.deepEqual(
    parseCatchUpRecord(JSON.stringify({ v: 1, lastVisit: 1000.8, dismissedUntil: 1200.2 })),
    { v: 1, lastVisit: 1000, dismissedUntil: 1200 },
  );

  const store = memoryStorage();
  const key = catchUpStorageKey("alice");
  assert.equal(writeCatchUpRecord(store, key, { v: 1, lastVisit: 0, dismissedUntil: 0 }), false);
  assert.equal(writeCatchUpRecord(store, key, { v: 1, lastVisit: 5000, dismissedUntil: 4000 }), true);
  assert.deepEqual(readCatchUpRecord(store, key), { v: 1, lastVisit: 5000, dismissedUntil: 4000 });

  const broken: CatchUpStorage = {
    getItem: () => { throw new Error("blocked"); },
    setItem: () => { throw new Error("quota"); },
  };
  assert.equal(readCatchUpRecord(broken, key), null);
  assert.equal(writeCatchUpRecord(broken, key, { v: 1, lastVisit: 5000, dismissedUntil: 0 }), false);
});

test("resolveCatchUpVisit avoids first-visit spam, stays stable across StrictMode/tab returns, and handles owner switches and dismissal", () => {
  const guestKey = catchUpStorageKey(undefined);
  const aliceKey = catchUpStorageKey("alice");
  const t0 = 1_700_000_000;

  // First visit seeds storage without showing catch-up.
  const first = resolveCatchUpVisit({ ownerKey: guestKey, record: null, nowSec: t0 });
  assert.equal(first.session.since, null);
  assert.equal(first.session.committed, true);
  assert.deepEqual(first.seedRecord, { v: 1, lastVisit: t0, dismissedUntil: 0 });

  // Blocked storage retry keeps previous silent session without re-seeding.
  const blockedRetry = resolveCatchUpVisit({ ownerKey: guestKey, record: null, nowSec: t0 + 10, previous: first.session });
  assert.equal(blockedRetry.session.since, null);
  assert.equal(blockedRetry.seedRecord, undefined);

  // Short reload or tab return does not show catch-up.
  const shortReturn = resolveCatchUpVisit({ ownerKey: guestKey, record: first.seedRecord!, nowSec: t0 + CATCH_UP_MIN_AWAY_SEC - 1 });
  assert.equal(shortReturn.session.since, null);

  // Meaningful absence opens an uncommitted catch-up session anchored at lastVisit.
  const tBack = t0 + CATCH_UP_MIN_AWAY_SEC + 60;
  const returned = resolveCatchUpVisit({ ownerKey: guestKey, record: first.seedRecord!, nowSec: tBack });
  assert.equal(returned.session.since, t0);
  assert.equal(returned.session.committed, false);

  // StrictMode remount / brief tab switch preserves the exact session.
  const strictRemount = resolveCatchUpVisit({
    ownerKey: guestKey,
    record: first.seedRecord!,
    nowSec: tBack + 5,
    previous: returned.session,
  });
  assert.equal(strictRemount.session.since, t0);
  assert.equal(strictRemount.session.committed, false);

  // Switching owner ignores guest's previous session and seeds independently.
  const aliceFirst = resolveCatchUpVisit({
    ownerKey: aliceKey,
    record: null,
    nowSec: tBack + 10,
    previous: strictRemount.session,
  });
  assert.equal(aliceFirst.session.ownerKey, aliceKey);
  assert.equal(aliceFirst.session.since, null);

  // Cross-tab dismissal hides an active session without affecting later absences.
  const dismissed = buildDismissRecord(first.seedRecord!, {
    since: t0,
    items: [story({ id: 1, time: tBack + 20 })],
    nowSec: tBack + 15,
  });
  assert.equal(dismissed.dismissedUntil, tBack + 20);
  assert.equal(isDismissedByRecord(strictRemount.session, dismissed), true);
  const afterCrossTab = resolveCatchUpVisit({
    ownerKey: guestKey,
    record: dismissed,
    nowSec: tBack + 30,
    previous: strictRemount.session,
  });
  assert.equal(afterCrossTab.session.since, null);
  assert.equal(afterCrossTab.session.dismissed, true);

  // After another meaningful absence past dismissal, only stories newer than dismissedUntil qualify.
  const nextReturn = resolveCatchUpVisit({
    ownerKey: guestKey,
    record: dismissed,
    nowSec: afterCrossTab.session.lastActive + CATCH_UP_MIN_AWAY_SEC,
    previous: afterCrossTab.session,
  });
  assert.equal(nextReturn.session.since, dismissed.dismissedUntil);
  assert.equal(nextReturn.session.dismissed, false);

  // A very recent dismissal in another tab suppresses a fresh mount even if lastVisit is old.
  const oldVisitNewDismiss = { v: 1 as const, lastVisit: t0, dismissedUntil: tBack };
  const suppressed = resolveCatchUpVisit({
    ownerKey: guestKey,
    record: oldVisitNewDismiss,
    nowSec: tBack + 60,
  });
  assert.equal(suppressed.session.since, null);
});

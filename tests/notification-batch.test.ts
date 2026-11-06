import { test } from "node:test";
import assert from "node:assert/strict";
import { notificationBatch } from "../lib/notification-batch.ts";
import { loadNotificationPage } from "../lib/notifications-client.ts";
import type { Item } from "../lib/hn.ts";
import type { NotificationBatch, ReplyBoundary } from "../lib/notification-types.ts";

type SearchCall = { parents: number[]; range: { after?: number; through?: number; before?: ReplyBoundary }; recent: boolean };
const item = (id: number, parent: number, extra: Partial<Item> = {}): Item => ({
  id, parent, type: "comment", by: "reader", time: id, ...extra,
});
const candidate = (id: number, time = id): ReplyBoundary => ({ id, time });
const emptyBatch = (overrides: Partial<NotificationBatch> = {}): NotificationBatch => ({
  candidates: [], items: [], through: 900, scanned: 0, total: 0, ...overrides,
});

test("history discovery scans at most 1,000 submitted parents and continues below a stable ID", async () => {
  const submitted = Array.from({ length: 1005 }, (_, index) => index + 1);
  const calls: SearchCall[] = [];
  const deps = {
    search: async (parents: number[], range: SearchCall["range"], recent: boolean) => {
      calls.push({ parents, range, recent });
      return [];
    },
    verify: async () => [],
  };

  const first = await notificationBatch(submitted, "owner", { through: 900 }, deps);
  assert.equal(first.total, 1005);
  assert.equal(first.scanned, 1000);
  assert.equal(first.nextScan, "p6");
  assert.deepEqual(calls.flatMap((call) => call.parents), submitted.slice().sort((a, b) => b - a).slice(0, 1000));

  // New, higher submissions do not move an ID-based continuation boundary.
  calls.length = 0;
  const second = await notificationBatch([...submitted, 2000, 3000], "owner", {
    through: 900, scan: first.nextScan,
  }, deps);
  assert.equal(second.nextScan, undefined);
  assert.equal(second.scanned, 1007);
  assert.deepEqual(calls.flatMap((call) => call.parents), [5, 4, 3, 2, 1]);
});

test("parent groups are bounded and no more than six search requests run concurrently", async () => {
  let active = 0;
  let peak = 0;
  const groupSizes: number[] = [];
  const result = await notificationBatch(Array.from({ length: 1000 }, (_, i) => i + 1), "owner", { through: 10 }, {
    search: async (parents) => {
      groupSizes.push(parents.length);
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 0));
      active--;
      return [];
    },
    verify: async () => [],
  });
  assert.equal(result.scanned, 1000);
  assert.equal(groupSizes.length, 10);
  assert.ok(groupSizes.every((size) => size > 0 && size <= 100));
  assert.equal(peak, 6);
});

test("recent discovery uses exhaustive, disjoint inclusive 60-second windows and continues by time", async () => {
  const calls: SearchCall[] = [];
  const deps = {
    search: async (parents: number[], range: SearchCall["range"], recent: boolean) => {
      calls.push({ parents, range, recent });
      return [];
    },
    verify: async () => [],
  };
  const first = await notificationBatch([7, 8], "owner", { after: 0, through: 1000 }, deps);
  assert.equal(calls.length, 10);
  assert.ok(calls.every((call) => call.recent && call.parents.length === 2));
  const intervals = calls.map(({ range }) => [range.after!, range.through!]);
  assert.deepEqual(intervals, Array.from({ length: 10 }, (_, i) => [941 - i * 60, 1000 - i * 60]));
  for (let i = 1; i < intervals.length; i++) assert.equal(intervals[i][1] + 1, intervals[i - 1][0]);
  assert.equal(first.scanned, 600);
  assert.equal(first.total, 1001);
  assert.equal(first.nextScan, "t400");

  calls.length = 0;
  const next = await notificationBatch([7, 8], "owner", { after: 0, through: 1000, scan: first.nextScan }, deps);
  assert.equal(calls.length, 7);
  assert.deepEqual([calls[0].range.after, calls[0].range.through], [341, 400]);
  assert.deepEqual([calls[6].range.after, calls[6].range.through], [0, 40]);
  assert.equal(next.scanned, 1001);
  assert.equal(next.nextScan, undefined);
});

test("official verification filters moderation, owner, wrong-parent, and non-comment results", async () => {
  let verifiedIds: number[] = [];
  const result = await notificationBatch([10, 20], "owner", { through: 500 }, {
    search: async () => [101, 102, 103, 104, 105, 106, 107].map((id) => item(id, 10)),
    verify: async (ids) => {
      verifiedIds = ids;
      return [
        item(101, 10),
        item(102, 10, { by: "owner" }),
        item(103, 10, { deleted: true }),
        item(104, 10, { dead: true }),
        item(105, 999),
        item(106, 10, { type: "story" }),
        item(107, 20),
      ];
    },
  });
  assert.deepEqual(verifiedIds.sort((a, b) => a - b), [101, 102, 103, 104, 105, 106, 107]);
  assert.deepEqual(result.items.map(({ id }) => id), [101, 107]);
  assert.equal(result.candidates.length, 7);
});

test("the global top 25 raw candidates retain missing or deleted IDs for stable paging", async () => {
  const result = await notificationBatch([1], "owner", { through: 900 }, {
    search: async () => Array.from({ length: 30 }, (_, index) => item(index + 1, 1, { time: 900 - index })),
    verify: async (ids) => ids.filter((id) => id !== 1 && id !== 2).map((id) =>
      item(id, 1, id === 3 ? { deleted: true } : {})),
  });
  assert.equal(result.candidates.length, 25);
  assert.deepEqual(result.candidates.slice(0, 3).map(({ id }) => id), [1, 2, 3]);
  assert.equal(result.items.some(({ id }) => id <= 3), false);
  assert.deepEqual(result.candidates.at(-1), candidate(25, 876));
});

test("loader merges batches globally, displays newest 24, and cursors from the 24th raw candidate", async () => {
  const requests: URLSearchParams[] = [];
  let call = 0;
  const transport = async (url: string) => {
    const params = new URL(url, "https://hacx.test").searchParams;
    requests.push(params);
    call++;
    if (call === 1) return emptyBatch({
      through: 1234,
      candidates: Array.from({ length: 25 }, (_, i) => candidate(100 - i, 1000 - i)),
      items: Array.from({ length: 25 }, (_, i) => 100 - i).filter((id) => id !== 77).map((id) => item(id, 1)),
      nextScan: "p50", scanned: 100, total: 200,
    });
    return emptyBatch({
      through: 1234,
      candidates: Array.from({ length: 10 }, (_, i) => candidate(75 - i, 975 - i)),
      items: [], scanned: 100, total: 200,
    });
  };
  const page = await loadNotificationPage("alice", {
    after: 10,
    before: { time: 1001, id: 500, through: 1234 },
    fresh: true,
  }, transport);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].get("owner"), "alice");
  assert.equal(requests[0].get("after"), "10");
  assert.equal(requests[0].get("through"), "1234");
  assert.equal(requests[0].get("beforeTime"), "1001");
  assert.equal(requests[0].get("beforeId"), "500");
  assert.equal(requests[0].get("scan"), null);
  assert.equal(requests[1].get("scan"), "p50");
  assert.equal(requests[1].get("cut"), "976");
  assert.equal(page.through, 1234);
  assert.equal(page.items.length, 23);
  assert.deepEqual(page.items.slice(0, 3).map(({ id }) => id), [100, 99, 98]);
  assert.deepEqual(page.next, { id: 77, time: 977, through: 1234 });
});

test("loader forwards aborts and rejects a scan token that repeats", async () => {
  const controller = new AbortController();
  controller.abort();
  let called = false;
  await assert.rejects(loadNotificationPage("alice", { signal: controller.signal }, async () => {
    called = true;
    return emptyBatch();
  }));
  assert.equal(called, false);

  let calls = 0;
  await assert.rejects(loadNotificationPage("alice", {}, async () => {
    calls++;
    return emptyBatch({ nextScan: "p10" });
  }), /did not advance/);
  assert.equal(calls, 2);
});

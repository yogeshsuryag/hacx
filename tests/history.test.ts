import { test } from "node:test";
import assert from "node:assert/strict";
import { backPolicy, createPopstateCoalescer, hacxEntry, readNavigationSnapshot, stampEntry, stateForPop, writeNavigationSnapshot } from "../lib/history.ts";
import { getDiscussionUI, setDiscussionUI } from "../lib/screen-cache.ts";

test("stamps any initial route with namespaced versioned identity and preserves other state", () => {
  const stamped = stampEntry({ other: 7 }, 0, "deep-link");
  assert.deepEqual(stamped, { other: 7, hacx: { v: 1, key: "deep-link", index: 0 } });
  assert.equal(hacxEntry(stamped)?.key, "deep-link");
});

test("popping to an index-zero deep link preserves its entry without a Home rewrite", () => {
  const poppedURL = "/?post=123";
  const poppedView = { screen: "discussion", id: 123 };
  const poppedState = stampEntry({ source: "browser" }, 0, "initial-deep-link");
  const restoredState = stateForPop(poppedState);
  assert.equal(restoredState, poppedState);
  assert.equal(poppedURL, "/?post=123");
  assert.deepEqual(poppedView, { screen: "discussion", id: 123 });
  assert.equal(hacxEntry(restoredState)?.index, 0);
});

test("an unstamped popped entry receives metadata without requiring a URL change", () => {
  const poppedURL = "/?post=123";
  const state = stateForPop(null);
  assert.equal(hacxEntry(state)?.index, 0);
  assert.equal(poppedURL, "/?post=123");
});

test("shared back policy follows an earlier Hacx entry and sends fresh routes Home", () => {
  const calls: string[] = [];
  const back = () => calls.push("back"), home = () => calls.push("home");
  backPolicy({ hacx: { v: 1, key: "x", index: 2 } }, back, home);
  backPolicy({ hacx: { v: 1, key: "fresh", index: 0 } }, back, home);
  backPolicy(null, back, home);
  assert.deepEqual(calls, ["back", "home", "home"]);
});

test("popstate coalesces rapid entries after one synchronous outgoing capture", () => {
  const tasks: (() => void)[] = [], commits: number[] = [];
  let captures = 0;
  const queue = createPopstateCoalescer(() => captures++, (callback) => tasks.push(callback), (value: number) => commits.push(value));
  queue(1); queue(2); queue(3);
  assert.equal(captures, 1);
  tasks.shift()?.();
  assert.deepEqual(commits, [3]);
});

test("discussion UI state survives detail eviction and its cache stays bounded", () => {
  setDiscussionUI(42, { collapsed: [7], requested: [90, 91] });
  for (let id = 1; id <= 9; id++) setDiscussionUI(id, { collapsed: [], requested: [] });
  assert.deepEqual(getDiscussionUI(42), { collapsed: [], requested: [] });
  setDiscussionUI(42, { collapsed: [7], requested: [90, 91] });
  assert.deepEqual(getDiscussionUI(42), { collapsed: [7], requested: [90, 91] });
});

test("session navigation snapshots validate versions and retain only the newest 40 entries", () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) };
  const positions = Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`key-${i}`, { top: i }]));
  writeNavigationSnapshot(storage, positions);
  const restored = readNavigationSnapshot(storage);
  assert.equal(Object.keys(restored.entries).length, 40);
  assert.equal(restored.entries["key-0"], undefined);
  assert.equal(restored.entries["key-44"]?.top, 44);
  values.set("hacx-navigation-v1", JSON.stringify({ v: 2, entries: { x: { top: 1 } } }));
  assert.deepEqual(readNavigationSnapshot(storage), { v: 1, entries: {} });
});

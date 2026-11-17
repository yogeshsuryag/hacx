import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_HOME_TABS,
  MAX_HOME_TABS,
  HOME_TAB_LABELS,
  isHomeTab,
  labelForHomeTab,
  parseHomeTabs,
  toggleHomeTab,
} from "../lib/home-tabs.ts";

test("fresh storage yields exactly the two default tabs", () => {
  assert.deepEqual(parseHomeTabs(undefined), ["foryou", "new"]);
  assert.deepEqual(parseHomeTabs(null), ["foryou", "new"]);
  assert.deepEqual(parseHomeTabs({}), ["foryou", "new"]);
  assert.deepEqual(DEFAULT_HOME_TABS, ["foryou", "new"]);
  assert.equal(HOME_TAB_LABELS.new, "Latest");
});

test("persisted tabs drop unknown ids, duplicates and non-strings", () => {
  assert.deepEqual(parseHomeTabs(["ask", "nope", "ask", 7, null, "show"]), ["foryou", "ask", "show"]);
  assert.deepEqual(parseHomeTabs(["foryou", "new"]), ["foryou", "new"]);
  assert.deepEqual(parseHomeTabs([]), ["foryou"]);
});

test("For you is always first and non-removable, and the strip is capped", () => {
  assert.deepEqual(parseHomeTabs(["new", "ask", "foryou"]), ["foryou", "new", "ask"]);
  const tooMany = ["new", "ask", "show", "job", "best", "following", "top"];
  const parsed = parseHomeTabs(tooMany);
  assert.equal(parsed.length, MAX_HOME_TABS);
  assert.equal(parsed[0], "foryou");
  assert.deepEqual(toggleHomeTab(parsed, "top"), parsed);
  assert.deepEqual(toggleHomeTab(parsed, "foryou"), parsed);
});

test("toggle adds and removes optional feeds without mutating the input", () => {
  const tabs = parseHomeTabs(["new"]);
  const added = toggleHomeTab(tabs, "ask");
  assert.deepEqual(added, ["foryou", "new", "ask"]);
  assert.deepEqual(tabs, ["foryou", "new"]);
  assert.deepEqual(toggleHomeTab(added, "ask"), ["foryou", "new"]);
  assert.deepEqual(toggleHomeTab(tabs, "unknown" as never), tabs);
});

test("feed ids and labels stay in sync with the navigation feeds", () => {
  assert.equal(isHomeTab("job"), true);
  assert.equal(isHomeTab("jobs"), false);
  assert.equal(labelForHomeTab("job"), "Jobs");
  assert.equal(labelForHomeTab("new"), "Latest");
  for (const name of Object.keys(HOME_TAB_LABELS)) assert.ok(isHomeTab(name));
});

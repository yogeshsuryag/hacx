import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_HOME_TABS,
  MAX_HOME_TABS,
  HOME_TAB_LABELS,
  isHomeTab,
  isLegacyDefaultHomeTabs,
  labelForHomeTab,
  parseHomeTabs,
  toggleHomeTab,
} from "../lib/home-tabs.ts";
import { HOME_TABS_KEY, readHomeTabs, writeHomeTabs } from "../lib/preferences.ts";

test("fresh storage yields exactly the three default tabs", () => {
  assert.deepEqual(parseHomeTabs(undefined), ["foryou", "new", "top"]);
  assert.deepEqual(parseHomeTabs(null), ["foryou", "new", "top"]);
  assert.deepEqual(parseHomeTabs({}), ["foryou", "new", "top"]);
  assert.deepEqual(DEFAULT_HOME_TABS, ["foryou", "new", "top"]);
  assert.equal(HOME_TAB_LABELS.new, "Latest");
});

test("the old two-tab default migrates to the new default", () => {
  const legacy = ["foryou", "new"];
  assert.equal(isLegacyDefaultHomeTabs(legacy), true);
  assert.equal(isLegacyDefaultHomeTabs(["foryou", "new", "top"]), false);
  assert.equal(isLegacyDefaultHomeTabs(["new", "foryou"]), false);
  assert.equal(isLegacyDefaultHomeTabs(null), false);
  assert.deepEqual(parseHomeTabs(legacy), ["foryou", "new", "top"]);
  assert.notDeepEqual(parseHomeTabs(legacy), legacy);
});

test("any other stored list is a customisation and stays unchanged", () => {
  assert.deepEqual(parseHomeTabs(["foryou", "best"]), ["foryou", "best"]);
  assert.deepEqual(parseHomeTabs(["foryou", "new", "ask"]), ["foryou", "new", "ask"]);
  assert.deepEqual(parseHomeTabs(["foryou", "new", "top"]), ["foryou", "new", "top"]);
});

test("persisted tabs drop unknown ids, duplicates and non-strings", () => {
  assert.deepEqual(parseHomeTabs(["ask", "nope", "ask", 7, null, "show"]), ["foryou", "ask", "show"]);
  assert.deepEqual(parseHomeTabs([]), ["foryou"]);
  assert.deepEqual(parseHomeTabs(["new"]), ["foryou", "new"]);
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

test("reading the old default rewrites it, but custom lists are untouched", () => {
  const store = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    },
  });
  try {
    store.set(HOME_TABS_KEY, JSON.stringify(["foryou", "new"]));
    assert.deepEqual(readHomeTabs(), ["foryou", "new", "top"]);
    assert.deepEqual(JSON.parse(store.get(HOME_TABS_KEY)!), ["foryou", "new", "top"]);

    store.set(HOME_TABS_KEY, JSON.stringify(["foryou", "best"]));
    assert.deepEqual(readHomeTabs(), ["foryou", "best"]);
    assert.equal(store.get(HOME_TABS_KEY), JSON.stringify(["foryou", "best"]));

    store.set(HOME_TABS_KEY, JSON.stringify(["foryou", "new", "ask"]));
    assert.deepEqual(readHomeTabs(), ["foryou", "new", "ask"]);
    assert.equal(store.get(HOME_TABS_KEY), JSON.stringify(["foryou", "new", "ask"]));

    store.clear();
    assert.deepEqual(readHomeTabs(), ["foryou", "new", "top"]);
    writeHomeTabs(["foryou", "new"]);
    assert.deepEqual(JSON.parse(store.get(HOME_TABS_KEY)!), ["foryou", "new", "top"]);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

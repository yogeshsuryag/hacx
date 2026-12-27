import { test } from "node:test";
import assert from "node:assert/strict";
import { retainScreens, screenKey, captureScroll, restoreScroll } from "../lib/screen-cache.ts";
import type { View } from "../lib/client.ts";

test("recent details are bounded without evicting navigation tabs", () => {
  let views: View[] = [{ screen: "home" }, { screen: "explore", q: "SQLite" }];
  for (let id = 1; id <= 8; id++) views = retainScreens(views, { screen: "post", id });
  assert.deepEqual(views.map(screenKey), ["home", "explore", "post:5", "post:6", "post:7", "post:8"]);
});

test("revisiting a detail preserves its identity and makes it most recently used", () => {
  let views: View[] = [1, 2, 3, 4].map((id) => ({ screen: "post", id }));
  views = retainScreens(views, { screen: "post", id: 1 });
  views = retainScreens(views, { screen: "profile", name: "alice" });
  assert.deepEqual(views.map(screenKey), ["post:3", "post:4", "post:1", "profile:alice"]);
});

test("search routes update one retained tab and unknown routes share About", () => {
  const views = retainScreens([{ screen: "explore", q: "old" }], { screen: "explore", q: "new" });
  assert.deepEqual(views, [{ screen: "explore", q: "new" }]);
  assert.equal(screenKey({ screen: "unrecognized" }), "about");
});

test("Find is a retained navigation tab with its own key", () => {
  assert.equal(screenKey({ screen: "find" }), "find");
  const views = retainScreens([{ screen: "home" }, { screen: "find", q: "old", tab: "saved" }], { screen: "find", q: "new", tab: "inbox" });
  assert.deepEqual(views.map(screenKey), ["home", "find"]);
  assert.deepEqual(views[1], { screen: "find", q: "new", tab: "inbox" });
});


test("scroll anchors ignore hidden copies of a story in other feed tabs", () => {
  const priorWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const calls: unknown[] = [];
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    scrollY: 500,
    innerHeight: 720,
    scrollTo: (position: unknown) => calls.push(position),
    scrollBy: (x: number, y: number) => calls.push([x, y]),
  } });
  const hidden = {
    dataset: { itemId: "42" },
    getClientRects: () => [],
    getBoundingClientRect: () => ({ top: 0, bottom: 0 }),
  };
  const visible = {
    dataset: { itemId: "42" },
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ top: 210, bottom: 430 }),
  };
  const header = {
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ bottom: 80 }),
  };
  const root = { querySelectorAll: (selector: string) =>
    selector.includes("page-header") ? [header] : [hidden, visible] };
  try {
    assert.deepEqual(Reflect.apply(captureScroll, null, [root]), {
      top: 500, item: "42", offset: 210,
    });
    Reflect.apply(restoreScroll, null, [root, { top: 500, item: "42", offset: 110 }]);
    assert.deepEqual(calls, [{ top: 500 }, [0, 100]]);
  } finally {
    if (priorWindow) Object.defineProperty(globalThis, "window", priorWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

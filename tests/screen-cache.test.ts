import { test } from "node:test";
import assert from "node:assert/strict";
import { retainScreens, screenKey } from "../lib/screen-cache.ts";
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

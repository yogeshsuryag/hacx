import test from "node:test";
import assert from "node:assert/strict";
import { NAV_ISLAND, navIslandIndex, screenDirection, SCREEN_DURATION_MS, outgoingHoldMs, surfaceOriginFromFab } from "../lib/motion.ts";

test("screen navigation pushes new screens and pops to retained screens", () => {
  assert.equal(screenDirection("home", "post:1", ["home"]), "push");
  assert.equal(screenDirection("post:1", "home", ["home", "post:1"]), "pop");
  assert.equal(screenDirection("post:1", "post:2", ["home", "post:1"]), "push");
  assert.equal(screenDirection("post:2", "post:1", ["home", "post:1", "post:2"]), "pop");
  assert.equal(screenDirection("home", "explore", ["home"]), "nav-next");
  assert.equal(screenDirection("explore", "home", ["home", "explore"]), "nav-prev");
  assert.equal(screenDirection("home", "profile:alice", ["home"]), "nav-next");
  assert.equal(screenDirection("profile:alice", "home", ["home", "profile:alice"]), "nav-prev");
  assert.equal(screenDirection("explore", "find", ["home", "explore"]), "nav-next");
  assert.equal(screenDirection("find", "explore", ["explore", "find"]), "nav-prev");
  assert.equal(screenDirection("find", "notifications", ["find"]), "nav-next");
  assert.equal(screenDirection("explore", "bookmarks", ["home", "explore"]), "nav-next");
  assert.equal(screenDirection("notifications", "explore", ["explore", "notifications"]), "nav-prev");
  assert.equal(screenDirection("profile:alice", "post:1", ["profile:alice"]), "push");
  assert.equal(screenDirection("post:1", "profile:alice", ["profile:alice", "post:1"]), "pop");
  assert.equal(screenDirection("home", "settings", ["home"]), "neutral");
  assert.equal(screenDirection("home", "home", ["home"]), "neutral");
});

test("nav island order is Home, Search, Find, Notifications, Bookmarks, Profile", () => {
  assert.deepEqual(NAV_ISLAND, ["home", "explore", "find", "notifications", "bookmarks", "profile"]);
  assert.equal(navIslandIndex("explore"), 1);
  assert.equal(navIslandIndex("find"), 2);
  assert.equal(navIslandIndex("notifications"), 3);
  assert.equal(navIslandIndex("profile:alice"), 5);
});

test("screen durations are 260ms push (r22), 200ms back, 50ms same-screen, 280ms nav island slide", () => {
  assert.equal(SCREEN_DURATION_MS.push, 260);
  assert.equal(SCREEN_DURATION_MS.pop, 200);
  assert.equal(SCREEN_DURATION_MS.neutral, 50);
  assert.equal(SCREEN_DURATION_MS["nav-next"], 280);
  assert.equal(SCREEN_DURATION_MS["nav-prev"], 280);
  assert.equal(outgoingHoldMs("push"), 280);
  assert.equal(outgoingHoldMs("pop"), 220);
  assert.equal(outgoingHoldMs("neutral"), 70);
  assert.equal(outgoingHoldMs("nav-next"), 300);
  assert.equal(outgoingHoldMs("nav-prev"), 300);
});

test("composer container-transform origin is the FAB centre in surface coordinates", () => {
  const fab = { left: 344, top: 800, width: 56, height: 56 };
  const surface = { left: 0, top: 500, width: 412, height: 400 };
  // FAB centre (372, 828) relative to the surface's top-left (0, 500).
  assert.deepEqual(surfaceOriginFromFab(fab, surface), { x: 372, y: 328 });
});

test("composer origin falls back to the sheet bottom centre when the FAB is hidden", () => {
  const hiddenFab = { left: 0, top: 0, width: 0, height: 0 };
  const surface = { left: 0, top: 500, width: 412, height: 400 };
  assert.deepEqual(surfaceOriginFromFab(hiddenFab, surface), { x: 206, y: 400 });
});

test("composer origin accounts for a non-zero surface left edge", () => {
  const fab = { left: 100, top: 40, width: 40, height: 40 };
  const surface = { left: 20, top: 10, width: 300, height: 500 };
  assert.deepEqual(surfaceOriginFromFab(fab, surface), { x: 100, y: 50 });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { edgeSwipeProgress, finishPullRefresh, movePullRefresh, shouldNavigateBack, startPullRefresh, updateScrollChrome, type Swipe } from "../lib/gestures.ts";

const swipe = (x: number, y: number, elapsed = 300, startX = 0, startY = 20): Swipe => ({
  start: { x: startX, y: startY, time: 0 },
  current: { x, y, time: elapsed },
});

test("edge gesture tracks horizontal travel, honors reduced motion, and rejects vertical scroll", () => {
  assert.equal(edgeSwipeProgress(swipe(90, 35), 390), 90);
  assert.equal(edgeSwipeProgress(swipe(90, 35), 390, true), 0);
  assert.equal(edgeSwipeProgress(swipe(40, 100), 390), 0);
});

test("back requires distance or velocity and cannot be triggered by vertical travel", () => {
  assert.equal(shouldNavigateBack(swipe(120, 20), 390), true);
  assert.equal(shouldNavigateBack(swipe(50, 20, 50), 390), true);
  assert.equal(shouldNavigateBack(swipe(30, 20), 390), false);
  assert.equal(shouldNavigateBack(swipe(120, 180), 390), false);
});

test("pull-to-refresh tracks downward distance only at the top and triggers at threshold", () => {
  assert.equal(startPullRefresh(10, 10, false), null);
  const start = startPullRefresh(10, 10, true)!;
  const shortPull = movePullRefresh(start, 12, 70, true)!;
  assert.equal(shortPull.distance, 60);
  assert.equal(finishPullRefresh(shortPull), false);
  const ready = movePullRefresh(shortPull, 12, 100, true)!;
  assert.equal(ready.distance, 90);
  assert.equal(finishPullRefresh(ready), true);
  assert.equal(finishPullRefresh(movePullRefresh(start, 12, 0, true)), false);
  assert.equal(movePullRefresh(start, 12, 100, false), null);
  assert.equal(movePullRefresh(start, 120, 100, true), null);
  assert.equal(finishPullRefresh(null), false);
});

test("scroll chrome uses direction hysteresis and stays visible at top", () => {
  assert.equal(updateScrollChrome(false, 20, 25), false);
  assert.equal(updateScrollChrome(false, 20, 32), true);
  assert.equal(updateScrollChrome(true, 32, 25), true);
  assert.equal(updateScrollChrome(true, 32, 20), false);
  assert.equal(updateScrollChrome(true, 20, 0), false);
});

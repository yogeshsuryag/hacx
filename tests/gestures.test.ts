import { test } from "node:test";
import assert from "node:assert/strict";
import { edgeSwipeProgress, finishPullRefresh, homeSwipeTarget, movePullRefresh, pullVisuals, rubberBand, shouldAbandonEdgeSwipe, shouldCloseDrawer, shouldNavigateBack, startPullRefresh, updateScrollChrome, type Swipe } from "../lib/gestures.ts";

const swipe = (x: number, y: number, elapsed = 300, startX = 0, startY = 20): Swipe => ({
  start: { x: startX, y: startY, time: 0 },
  current: { x, y, time: elapsed },
});

test("edge gesture tracks horizontal travel, honors reduced motion, and rejects vertical scroll", () => {
  assert.equal(edgeSwipeProgress(swipe(90, 35), 390), 90);
  assert.equal(edgeSwipeProgress(swipe(90, 35), 390, true), 0);
  assert.equal(edgeSwipeProgress(swipe(40, 100), 390), 0);
});

test("realistic edge pointer sequences survive slop, reject vertical scroll, and honor reduced motion", () => {
  const sequence = (points: [number, number][], reducedMotion = false) => {
    const start = { x: 8, y: 20, time: 0 };
    let current: Swipe = { start, current: start };
    let abandoned = false;
    const transforms: number[] = [];
    for (const [x, y] of points) {
      current = { start, current: { x, y, time: x + y } };
      if (shouldAbandonEdgeSwipe(current)) {
        abandoned = true;
        break;
      }
      const progress = edgeSwipeProgress(current, 390, reducedMotion);
      if (progress) transforms.push(progress);
    }
    return { abandoned, transforms, back: !abandoned && shouldNavigateBack(current, 390) };
  };

  const rightSwipe = sequence([[10, 20], [14, 21], [35, 22], [140, 24]]);
  assert.equal(rightSwipe.abandoned, false);
  assert.deepEqual(rightSwipe.transforms, [27, 132]);
  assert.equal(rightSwipe.back, true);

  const vertical = sequence([[9, 24], [12, 36], [14, 80], [18, 150]]);
  assert.equal(vertical.abandoned, true);
  assert.equal(vertical.back, false);

  const reduced = sequence([[10, 20], [14, 21], [35, 22], [140, 24]], true);
  assert.equal(reduced.abandoned, false);
  assert.deepEqual(reduced.transforms, []);
  assert.equal(reduced.back, true);
});

test("back requires distance or velocity and cannot be triggered by vertical travel", () => {
  assert.equal(shouldNavigateBack(swipe(120, 20), 390), true);
  assert.equal(shouldNavigateBack(swipe(50, 20, 50), 390), true);
  assert.equal(shouldNavigateBack(swipe(30, 20), 390), false);
  assert.equal(shouldNavigateBack(swipe(120, 180), 390), false);
});

test("drawer closes on a third-width drag or a quick release flick", () => {
  assert.equal(shouldCloseDrawer(130, 400, 0), true);
  assert.equal(shouldCloseDrawer(60, 400, 0), false);
  assert.equal(shouldCloseDrawer(40, 400, 0.2), true);
  assert.equal(shouldCloseDrawer(120, 400, 0), false);
  assert.equal(shouldCloseDrawer(40, 400, 0.11), false);
});

test("home swipe targets one adjacent tab and reports null at the ends", () => {
  assert.equal(homeSwipeTarget(0, 2, -50), 1);
  assert.equal(homeSwipeTarget(1, 2, -50), null);
  assert.equal(homeSwipeTarget(0, 2, 50), null);
  assert.equal(homeSwipeTarget(2, 4, 50), 1);
  assert.equal(homeSwipeTarget(3, 4, -50), null);
});

test("rubber band resists with rising friction and caps just below 64px", () => {
  assert.equal(rubberBand(0), 0);
  assert.ok(rubberBand(1000) < 64);
  assert.ok(Math.abs(rubberBand(-160) - -40.45) < 0.01);
  assert.ok(rubberBand(100) > 0 && rubberBand(100) < rubberBand(200));
  assert.equal(rubberBand(-100), -rubberBand(100));
});

test("pull-to-refresh tracks downward distance only at the top and triggers at threshold", () => {
  assert.equal(startPullRefresh(10, 10, false), null);
  const start = startPullRefresh(10, 10, true)!;
  const shortPull = movePullRefresh(start, 12, 70, true)!;
  assert.equal(shortPull.distance, 60);
  assert.equal(finishPullRefresh(shortPull), false);
  const ready = movePullRefresh(shortPull, 12, 100, true)!;
  assert.equal(ready.distance, 90);
  assert.equal(movePullRefresh(start, 12, 210, true)!.distance, 200, "no clamp at 96px");
  assert.equal(movePullRefresh(start, 12, 1000, true)!.distance, 240, "generous raw-travel cap");
  assert.equal(finishPullRefresh(ready), true);
  assert.equal(finishPullRefresh(movePullRefresh(start, 12, 0, true)), false);
  assert.equal(movePullRefresh(start, 12, 100, false), null);
  assert.equal(movePullRefresh(start, 120, 100, true), null);
  assert.equal(finishPullRefresh(null), false);
});

test("pull visuals ease the arc with rising friction and turn with the finger", () => {
  assert.deepEqual(pullVisuals(0), { eased: 0, content: 0, opacity: 0, rotate: 0 });
  const ready = pullVisuals(72);
  assert.ok(Math.abs(ready.eased - 50.7) < 0.1, `eased at trigger: ${ready.eased}`);
  assert.equal(ready.content, ready.eased);
  assert.equal(ready.rotate, ready.eased * 4);
  assert.equal(ready.opacity, 1);
  assert.ok(pullVisuals(240).eased < 96, "content approaches but never reaches 96px");
  assert.ok(Math.abs(pullVisuals(200).content - 84) < 0.1, "pull 200px moves the feed ~84px");
  for (let distance = 1; distance <= 240; distance++) {
    assert.ok(pullVisuals(distance).eased > pullVisuals(distance - 1).eased, `not monotonic at ${distance}`);
  }
  assert.equal(pullVisuals(0).opacity, 0);
  assert.ok(pullVisuals(12).opacity > 0 && pullVisuals(12).opacity < 1);
  assert.equal(pullVisuals(240).opacity, 1, "opacity reaches 1 during the pull");
});

test("scroll chrome uses direction hysteresis and stays visible at top", () => {
  assert.equal(updateScrollChrome(false, 20, 25), false);
  assert.equal(updateScrollChrome(false, 20, 32), true);
  assert.equal(updateScrollChrome(true, 32, 25), true);
  assert.equal(updateScrollChrome(true, 32, 20), false);
  assert.equal(updateScrollChrome(true, 20, 0), false);
});

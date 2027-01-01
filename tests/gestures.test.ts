import { test } from "node:test";
import assert from "node:assert/strict";
import { ROOT_SCREENS, edgeSwipeProgress, finishPullRefresh, homeSwipeTarget, isRootScreen, movePullRefresh, pagerDecision, pullVisuals, rubberBand, shouldAbandonEdgeSwipe, shouldCloseDrawer, shouldNavigateBack, startPullRefresh, stepScrollChrome, swipeVelocity, updateScrollChrome, type Swipe } from "../lib/gestures.ts";
import { bindTouchGesture } from "../lib/touch-gesture.ts";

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
  // r21: the release velocity (last ~100ms) decides a flick, not the average.
  assert.equal(shouldNavigateBack(swipe(60, 20, 2000), 390, 0.6), true);
  assert.equal(shouldNavigateBack(swipe(60, 20, 50), 390, 0.05), false);
  assert.equal(shouldNavigateBack(swipe(20, 10, 10), 390, 2), false);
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

test("pull visuals ease the feed with rising friction and grow the logo to the threshold", () => {
  assert.deepEqual(pullVisuals(0), { eased: 0, content: 0, progress: 0 });
  const ready = pullVisuals(72);
  assert.ok(Math.abs(ready.eased - 50.7) < 0.1, `eased at trigger: ${ready.eased}`);
  assert.equal(ready.content, ready.eased);
  assert.ok(Math.abs(ready.progress - 1) < 1e-9, "logo is fully grown at the release threshold");
  assert.ok(pullVisuals(36).progress > 0.5 && pullVisuals(36).progress < 1);
  assert.equal(pullVisuals(240).progress, 1, "logo holds its size past the threshold");
  assert.ok(pullVisuals(240).eased < 96, "content approaches but never reaches 96px");
  assert.ok(Math.abs(pullVisuals(200).content - 84) < 0.1, "pull 200px moves the feed ~84px");
  for (let distance = 1; distance <= 240; distance++) {
    assert.ok(pullVisuals(distance).eased > pullVisuals(distance - 1).eased, `not monotonic at ${distance}`);
  }
});

test("pager commits on distance or a directional flick and times the hand-off", () => {
  // Past a fifth of the width: commit, quicker the further the drag went.
  assert.deepEqual(pagerDecision(-150, 412, 0, true), { commit: true, duration: 178, dir: -1 });
  // Short and slow: spring back, quicker the less the drag moved.
  assert.deepEqual(pagerDecision(40, 412, 0, true), { commit: false, duration: 120, dir: 1 });
  // A flick in the swipe direction commits even below the distance threshold.
  assert.equal(pagerDecision(-40, 412, -0.2, true).commit, true);
  // A flick the other way, or no neighbour at all, never commits.
  assert.equal(pagerDecision(-40, 412, 0.2, true).commit, false);
  assert.equal(pagerDecision(-200, 412, -0.5, false).commit, false);
  // Long drags and edges of the distance band clamp to the minimum durations.
  assert.equal(pagerDecision(-400, 400, 0, true).duration, 140);
  assert.equal(pagerDecision(-380, 400, 0, true).duration, 140);
  assert.equal(pagerDecision(83, 412, 0, true).commit, true, "just over 20%");
  assert.equal(pagerDecision(82, 412, 0, false).duration, 120);
});

test("swipe velocity uses only the last 80ms of movement samples", () => {
  const samples = [
    { x: 0, t: 0 },
    { x: 100, t: 100 },
    { x: 110, t: 160 },
    { x: 130, t: 200 },
  ];
  assert.ok(Math.abs(swipeVelocity(samples, 200) - 0.5) < 0.001, "20px over the last 40ms");
  assert.equal(swipeVelocity([], 0), 0);
  assert.equal(swipeVelocity([{ x: 10, t: 100 }], 100), 0);
});

test("Find is a bottom-nav root in island order", () => {
  assert.deepEqual(ROOT_SCREENS, ["home", "explore", "notifications", "bookmarks", "find"]);
  assert.equal(isRootScreen("find"), true);
  assert.equal(isRootScreen("post"), false);
});

test("scroll chrome uses direction hysteresis and stays visible at top", () => {
  assert.equal(updateScrollChrome(false, 20, 25), false);
  assert.equal(updateScrollChrome(false, 20, 32), true);
  assert.equal(updateScrollChrome(true, 32, 25), true);
  assert.equal(updateScrollChrome(true, 32, 20), false);
  assert.equal(updateScrollChrome(true, 20, 0), false);
});

test("stepScrollChrome accumulates slow scrolling, tracks turning points, and ignores jitter", () => {
  // Slow downward scroll past the top zone collapses once 12px accumulates from the anchor.
  let state = { hidden: false, anchorY: 0 };
  for (const y of [10, 20, 30, 40, 50, 54]) state = stepScrollChrome(state.hidden, state.anchorY, y);
  assert.deepEqual(state, { hidden: false, anchorY: 54 });
  state = stepScrollChrome(state.hidden, state.anchorY, 60);
  assert.deepEqual(state, { hidden: false, anchorY: 54 });
  state = stepScrollChrome(state.hidden, state.anchorY, 66);
  assert.deepEqual(state, { hidden: true, anchorY: 66 });

  // Continuing downward advances the anchor so a small upward scroll expands right away.
  for (const y of [70, 80, 120, 200]) state = stepScrollChrome(state.hidden, state.anchorY, y);
  assert.deepEqual(state, { hidden: true, anchorY: 200 });

  // Micro-jitter up (5px < 8px) keeps chrome hidden without losing the lowest anchor.
  state = stepScrollChrome(state.hidden, state.anchorY, 195);
  assert.deepEqual(state, { hidden: true, anchorY: 200 });
  // Slow upward scroll reaching 8px from the anchor expands chrome.
  state = stepScrollChrome(state.hidden, state.anchorY, 192);
  assert.deepEqual(state, { hidden: false, anchorY: 192 });

  // Scrolling up while already visible pulls the anchor up with it.
  state = stepScrollChrome(state.hidden, state.anchorY, 150);
  assert.deepEqual(state, { hidden: false, anchorY: 150 });
  state = stepScrollChrome(state.hidden, state.anchorY, 161);
  assert.deepEqual(state, { hidden: false, anchorY: 150 });
  state = stepScrollChrome(state.hidden, state.anchorY, 162);
  assert.deepEqual(state, { hidden: true, anchorY: 162 });

  // Negative overscroll clamps to 0 and keeps chrome expanded.
  state = stepScrollChrome(true, 162, -20);
  assert.deepEqual(state, { hidden: false, anchorY: 0 });
  // Returning below 56px always expands chrome.
  assert.deepEqual(stepScrollChrome(true, 120, 55), { hidden: false, anchorY: 55 });
});

test("bindTouchGesture still delivers move and end events if the touched element detaches mid-swipe", () => {
  const windowTarget = new EventTarget();
  const childTarget = new EventTarget();
  const seen: string[] = [];
  let connected = true;

  const dispatchTouch = (type: string, x: number, touchesCount = 1) => {
    const touch = { identifier: 7, clientX: x, clientY: 180 };
    const makeEvent = () => {
      const event = new Event(type, { bubbles: true }) as Event & {
        touches: typeof touch[];
        changedTouches: typeof touch[];
      };
      event.touches = touchesCount ? [touch] : [];
      event.changedTouches = [touch];
      return event;
    };
    const childEvent = makeEvent();
    Object.defineProperty(childEvent, "target", { value: childTarget });
    childTarget.dispatchEvent(childEvent);
    if (connected) {
      const bubbleEvent = makeEvent();
      Object.defineProperty(bubbleEvent, "target", { value: childTarget });
      windowTarget.dispatchEvent(bubbleEvent);
    }
  };

  const unbind = bindTouchGesture(windowTarget, {
    down: (p) => seen.push(`down:${p.clientX}`),
    move: (p) => seen.push(`move:${p.clientX}`),
    up: (p) => seen.push(`up:${p.clientX}`),
  });

  // Start while connected (childEvent hits childTarget? wait: down only listens on start/windowTarget).
  const startEvent = new Event("touchstart", { bubbles: true }) as Event & {
    touches: { identifier: number; clientX: number; clientY: number }[];
    changedTouches: { identifier: number; clientX: number; clientY: number }[];
    target: EventTarget;
  };
  startEvent.touches = [{ identifier: 7, clientX: 300, clientY: 180 }];
  startEvent.changedTouches = [{ identifier: 7, clientX: 300, clientY: 180 }];
  Object.defineProperty(startEvent, "target", { value: childTarget });
  windowTarget.dispatchEvent(startEvent);

  // Move while connected (fires on both child and window in our harness; must NOT double-deliver).
  const sharedMove = new Event("touchmove", { bubbles: true }) as Event & {
    touches: { identifier: number; clientX: number; clientY: number }[];
    changedTouches: { identifier: number; clientX: number; clientY: number }[];
  };
  sharedMove.touches = [{ identifier: 7, clientX: 200, clientY: 180 }];
  sharedMove.changedTouches = [{ identifier: 7, clientX: 200, clientY: 180 }];
  Object.defineProperty(sharedMove, "target", { value: childTarget });
  childTarget.dispatchEvent(sharedMove);
  windowTarget.dispatchEvent(sharedMove);

  // Simulate DOM unmount mid-swipe: events fire ONLY on childTarget and never reach windowTarget.
  connected = false;
  dispatchTouch("touchmove", 80, 1);
  dispatchTouch("touchend", 80, 0);
  // After touchend cleans up the target listeners, stray moves on childTarget are ignored.
  dispatchTouch("touchmove", 40, 1);

  assert.deepEqual(seen, ["down:300", "move:200", "move:80", "up:80"]);
  unbind();
});

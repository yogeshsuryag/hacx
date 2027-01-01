import { NAV_ISLAND } from "./motion.ts";

export type Point = { x: number; y: number; time: number };
export type Swipe = { start: Point; current: Point };
export type PullRefresh = { startX: number; startY: number; distance: number };
export type SwipeSample = { x: number; t: number };

export function startPullRefresh(x: number, y: number, atTop: boolean): PullRefresh | null {
  return atTop ? { startX: x, startY: y, distance: 0 } : null;
}

export function movePullRefresh(pull: PullRefresh, x: number, y: number, atTop: boolean): PullRefresh | null {
  if (!atTop || Math.abs(x - pull.startX) > y - pull.startY) return null;
  // Keep the raw finger travel, with a generous cap so the feed keeps easing
  // down instead of hitting a wall at the old 96px clamp.
  return { ...pull, distance: Math.max(0, Math.min(240, y - pull.startY)) };
}

export function finishPullRefresh(pull: PullRefresh | null) {
  return !!pull && pull.distance >= 72;
}

export function pullVisuals(distance: number) {
  const eased = 96 * (1 - Math.exp(-distance / 96));
  return {
    eased,
    content: eased,
    // 0..1 toward the release threshold (72px of finger travel); drives the
    // header logo's drop and scale.
    progress: Math.min(1, eased / (96 * (1 - Math.exp(-72 / 96)))),
  };
}

export function edgeSwipeProgress(swipe: Swipe, width: number, reducedMotion = false) {
  const dx = swipe.current.x - swipe.start.x;
  const dy = Math.abs(swipe.current.y - swipe.start.y);
  if (dx <= 0 || dy > dx || dx < 12 || reducedMotion) return 0;
  return Math.min(dx, width * 0.8);
}

export function shouldAbandonEdgeSwipe(swipe: Swipe) {
  const dx = swipe.current.x - swipe.start.x;
  const dy = Math.abs(swipe.current.y - swipe.start.y);
  return Math.max(Math.abs(dx), dy) > 10 && dy > dx;
}

/** Commit a back swipe past 30% of the width, or on a flick: >= 32px with a
 *  release speed over 0.3px/ms (the last ~80ms, so a slow drag that ends in a
 *  flick still counts). Without samples, the whole-gesture average is used. */
export function shouldNavigateBack(swipe: Swipe, width: number, releaseVelocity?: number) {
  const dx = swipe.current.x - swipe.start.x;
  const dy = Math.abs(swipe.current.y - swipe.start.y);
  const elapsed = Math.max(1, swipe.current.time - swipe.start.time);
  const velocity = releaseVelocity ?? dx / elapsed;
  return dx >= 0 && dy <= dx && (dx >= width * 0.3 || (dx >= 32 && velocity >= 0.3));
}

// Side drawer: commit the close on a deliberate drag or a quick flick.
export function shouldCloseDrawer(distance: number, width: number, velocity: number) {
  return distance > 0.3 * width || velocity > 0.11;
}

// Home tab swipes: move one tab in the drag direction, but never past the ends
// of the strip. A null target means there is nowhere to go (rubber-band instead).
export function homeSwipeTarget(current: number, count: number, dx: number): number | null {
  const target = current + (dx < 0 ? 1 : -1);
  return target >= 0 && target < count ? target : null;
}

// Asymptotic resistance for a Home swipe at the first/last tab: rises quickly,
// approaches 64px but never reaches it, so the feed cannot drag into nothing.
export function rubberBand(dx: number): number {
  return Math.sign(dx) * 64 * (1 - Math.exp(-Math.abs(dx) / 160));
}

// Velocity of the last ~80ms of a gesture, from the {x,t} sample list kept on
// the swipe object. Samples are pruned to the window first, so a stale point
// from the start of a long slow drag cannot contribute to a flick.
export function swipeVelocity(samples: SwipeSample[], now: number): number {
  let first = samples[0];
  for (const sample of samples) {
    if (now - sample.t <= 80) { first = sample; break; }
  }
  const last = samples[samples.length - 1];
  if (!first || !last || last.t === first.t) return 0;
  return (last.x - first.x) / (last.t - first.t);
}

export type PagerDecision = {
  commit: boolean;
  duration: number;
  dir: -1 | 1;
};

// A Home swipe commits on a fifth-width drag or a flick in the swipe direction.
// The remaining-distance duration keeps a full-page hand-off brisk at any size.
export function pagerDecision(dx: number, width: number, velocity: number, hasTarget: boolean): PagerDecision {
  const dir: -1 | 1 = dx < 0 ? -1 : 1;
  const magnitude = Math.abs(dx);
  const commit = hasTarget && (magnitude > width * 0.2 || velocity * dir > 0.11);
  const duration = commit
    ? Math.max(140, Math.round(280 * (1 - magnitude / width)))
    : Math.max(120, Math.round(220 * magnitude / width));
  return { commit, duration, dir };
}

export function updateScrollChrome(hidden: boolean, previousY: number, y: number) {
  if (y <= 8) return false;
  if (!hidden && y - previousY >= 12) return true;
  if (hidden && previousY - y >= 12) return false;
  return hidden;
}

// ROUND4 chrome thresholds: collapse only below a settled scroll position after
// 12px of cumulative downward travel; expand after 8px upward or near the top.
export const CHROME_TOP_OFFSET = 56;
export const CHROME_HIDE_DELTA = 12;
export const CHROME_SHOW_DELTA = 8;

/**
 * Tracks a turning-point scroll anchor instead of overwriting previousY on every
 * frame, so slow or high-refresh-rate scrolling still crosses the hide/show
 * thresholds instead of leaving the top bar stuck.
 */
export function stepScrollChrome(hidden: boolean, anchorY: number, rawY: number): { hidden: boolean; anchorY: number } {
  const y = Math.max(0, rawY);
  if (y < CHROME_TOP_OFFSET) return { hidden: false, anchorY: y };
  if (!hidden) {
    if (y < anchorY) return { hidden: false, anchorY: y };
    if (y - anchorY >= CHROME_HIDE_DELTA) return { hidden: true, anchorY: y };
    return { hidden: false, anchorY };
  }
  if (y > anchorY) return { hidden: true, anchorY: y };
  if (anchorY - y >= CHROME_SHOW_DELTA) return { hidden: false, anchorY: y };
  return { hidden: true, anchorY };
}

/** Bottom-nav roots: no back swipe; every other screen is pushed (X). */
export const ROOT_SCREENS: readonly string[] = NAV_ISLAND;
export const isRootScreen = (screen: string | undefined) => !!screen && ROOT_SCREENS.includes(screen);

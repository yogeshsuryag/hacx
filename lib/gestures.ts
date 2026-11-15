export type Point = { x: number; y: number; time: number };
export type Swipe = { start: Point; current: Point };
export type PullRefresh = { startX: number; startY: number; distance: number };

export function startPullRefresh(x: number, y: number, atTop: boolean): PullRefresh | null {
  return atTop ? { startX: x, startY: y, distance: 0 } : null;
}

export function movePullRefresh(pull: PullRefresh, x: number, y: number, atTop: boolean): PullRefresh | null {
  if (!atTop || Math.abs(x - pull.startX) > y - pull.startY) return null;
  return { ...pull, distance: Math.max(0, Math.min(96, y - pull.startY)) };
}

export function finishPullRefresh(pull: PullRefresh | null) {
  return !!pull && pull.distance >= 72;
}

export function edgeSwipeProgress(swipe: Swipe, width: number, reducedMotion = false) {
  const dx = swipe.current.x - swipe.start.x;
  const dy = Math.abs(swipe.current.y - swipe.start.y);
  if (dx <= 0 || dy > dx || dx < 12) return 0;
  if (!reducedMotion) return Math.min(dx, width * 0.8);
  return 0;
}

export function shouldNavigateBack(swipe: Swipe, width: number) {
  const dx = swipe.current.x - swipe.start.x;
  const dy = Math.abs(swipe.current.y - swipe.start.y);
  const elapsed = Math.max(1, swipe.current.time - swipe.start.time);
  return dx >= 0 && dy <= dx && (dx >= width * 0.3 || (dx >= 48 && dx / elapsed >= 0.5));
}

export function updateScrollChrome(hidden: boolean, previousY: number, y: number) {
  if (y <= 8) return false;
  if (!hidden && y - previousY >= 12) return true;
  if (hidden && previousY - y >= 12) return false;
  return hidden;
}

export type Point = { x: number; y: number; time: number };
export type Swipe = { start: Point; current: Point };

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

export function shouldRefresh(swipe: Swipe, atTop: boolean) {
  return atTop && swipe.current.y - swipe.start.y >= 72 && Math.abs(swipe.current.y - swipe.start.y) > Math.abs(swipe.current.x - swipe.start.x);
}

export function updateScrollChrome(hidden: boolean, previousY: number, y: number) {
  if (y <= 8) return false;
  if (!hidden && y - previousY >= 12) return true;
  if (hidden && previousY - y >= 12) return false;
  return hidden;
}

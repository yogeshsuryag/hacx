export type ScreenDirection = "push" | "pop" | "neutral";

export function screenDirection(
  previous: string,
  next: string,
  retained: string[],
): ScreenDirection {
  if (next === previous) return "neutral";
  const isDetail = (key: string) => key.startsWith("post:") || key.startsWith("reader:") || key.startsWith("profile:");
  if (!isDetail(previous) && !isDetail(next)) return "neutral";
  return retained.includes(next) ? "pop" : "push";
}

/* Mirrors the ROUND4 :root tokens in app/motion.css. A screen transition must
   be held for at least its animation duration so the outgoing absolute screen
   is not removed (and dropped back into flow) before its keyframes finish. */
export const SCREEN_DURATION_MS: Record<ScreenDirection, number> = {
  push: 200,
  pop: 200,
  neutral: 50,
};

export function outgoingHoldMs(direction: ScreenDirection): number {
  return SCREEN_DURATION_MS[direction] + 20;
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/* Container-transform origin for the composer: the FAB centre expressed in the
   composer surface's own coordinate space. The FAB is hidden (zero-sized) on
   detail/other tabs and on desktop, so fall back to the sheet's bottom centre.
   Pure: no layout reads, so it is cheap to call once on open and easy to test. */
export function surfaceOriginFromFab(fab: RectLike, surface: RectLike): { x: number; y: number } {
  if (fab.width <= 0 || fab.height <= 0) {
    return { x: surface.width / 2, y: surface.height };
  }
  return {
    x: fab.left + fab.width / 2 - surface.left,
    y: fab.top + fab.height / 2 - surface.top,
  };
}

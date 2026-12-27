export type ScreenDirection = "push" | "pop" | "neutral" | "nav-next" | "nav-prev";

/** Bottom navigation island, left to right: Home, Search, Find, Notifications, Bookmarks, Profile. */
export const NAV_ISLAND = ["home", "explore", "find", "notifications", "bookmarks", "profile"] as const;

export function navIslandIndex(key: string): number {
  const tab = key.startsWith("profile:") ? "profile" : key;
  return (NAV_ISLAND as readonly string[]).indexOf(tab);
}

export function screenDirection(
  previous: string,
  next: string,
  retained: string[],
): ScreenDirection {
  if (next === previous) return "neutral";
  const from = navIslandIndex(previous);
  const to = navIslandIndex(next);
  if (from !== -1 && to !== -1 && from !== to) return to > from ? "nav-next" : "nav-prev";
  const isDetail = (key: string) => key.startsWith("post:") || key.startsWith("reader:") || key.startsWith("profile:");
  if (!isDetail(previous) && !isDetail(next)) return "neutral";
  return retained.includes(next) ? "pop" : "push";
}

/* Mirrors the ROUND4 :root tokens in app/motion.css (and TabPager's 280ms
   island slide). A screen transition must be held for at least its animation
   duration so the outgoing absolute screen is not removed (and dropped back
   into flow) before its keyframes finish. */
export const SCREEN_DURATION_MS: Record<ScreenDirection, number> = {
  push: 260,
  pop: 200,
  neutral: 50,
  "nav-next": 280,
  "nav-prev": 280,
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

/* Collapses a feed row that is leaving (Not interested, Done on the topic
   card) so the rows below glide up instead of jumping. Height is the
   documented exception to transform/opacity: one element, an occasional
   action. Opacity is gone by the halfway point so the row never shows clipped
   text. Reduced motion keeps only the fade. `done` runs exactly once. */
export const COLLAPSE_MS = 220;
export function collapseOut(el: HTMLElement | null, done: () => void): void {
  let finished = false;
  const finish = () => { if (!finished) { finished = true; done(); } };
  if (!el || typeof el.animate !== "function") { finish(); return; }
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const style = getComputedStyle(el);
  const frames: Keyframe[] = reduce
    ? [{ opacity: 1 }, { opacity: 0 }]
    : [
        { height: `${el.offsetHeight}px`, paddingTop: style.paddingTop, paddingBottom: style.paddingBottom, opacity: 1 },
        { opacity: 0, offset: 0.5 },
        { height: "0px", paddingTop: "0px", paddingBottom: "0px", opacity: 0 },
      ];
  el.style.overflow = "hidden";
  const animation = el.animate(frames, {
    duration: reduce ? 150 : COLLAPSE_MS,
    easing: "cubic-bezier(.23,1,.32,1)", // --ease-out
    fill: "forwards",
  });
  animation.onfinish = finish;
  animation.oncancel = finish;
}

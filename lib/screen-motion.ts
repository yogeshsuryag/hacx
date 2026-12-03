/** One-shot override for the next ScreenCache transition (e.g. a sheet that already animated). */
type Forced = "none" | "nav-next" | "nav-prev";
let forced: Forced | null = null;

export function forceNextScreenDirection(direction: Forced | null) {
  forced = direction;
}

export function peekForcedScreenDirection() {
  return forced;
}

export function clearForcedScreenDirection() {
  forced = null;
}

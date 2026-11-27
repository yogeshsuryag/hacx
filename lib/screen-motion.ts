/** One-shot override for the next ScreenCache transition (e.g. a sheet that already animated). */
let forced: "none" | null = null;

export function forceNextScreenDirection(direction: "none" | null) {
  forced = direction;
}

export function peekForcedScreenDirection() {
  return forced;
}

export function clearForcedScreenDirection() {
  forced = null;
}

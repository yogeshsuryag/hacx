export type ScreenDirection = "push" | "pop";

export function screenDirection(
  previous: string,
  next: string,
  retained: string[],
): ScreenDirection {
  return next !== previous && retained.includes(next) ? "pop" : "push";
}

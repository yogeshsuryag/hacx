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

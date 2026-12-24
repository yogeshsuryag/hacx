/** A rounded estimate, shown only when the extractor returned a word count. */
export function readingTime(words?: number) {
  if (!words || !Number.isFinite(words) || words < 1) return "";
  return `${Math.max(1, Math.round(words / 220))} min read`;
}

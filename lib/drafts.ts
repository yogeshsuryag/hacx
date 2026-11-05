export type Draft = { text: string; title: string; url: string };
export function normalizeDraft(value: unknown): Draft {
  const d =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  return {
    text:
      typeof value === "string"
        ? value
        : typeof d.text === "string"
          ? d.text
          : "",
    title: typeof d.title === "string" ? d.title : "",
    url: typeof d.url === "string" ? d.url : "",
  };
}
export function draftKey(username: string, itemId?: number, quote = false) {
  return `hacx-draft-${username}-${quote ? `quote-${itemId}` : itemId || "post"}`;
}

import type { EditableFields } from "./hn-manage.ts";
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


export function restoreEditDraft(latest: EditableFields, value: unknown) {
  const saved = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const source = saved.fields && typeof saved.fields === "object" ? saved.fields as Record<string, unknown> : saved;
  const original = saved.original && typeof saved.original === "object" ? saved.original as Record<string, unknown> : {};
  const restored: EditableFields = { ...latest };
  let hasDraft = false, changed = false;
  for (const name of Object.keys(latest) as (keyof EditableFields)[]) {
    if (typeof source[name] !== "string") continue;
    if (source[name] !== original[name]) { hasDraft = true; restored[name] = source[name]; }
    if (original[name] !== latest[name]) changed = true;
  }
  return hasDraft && changed ? { fields: latest, conflict: restored }
    : { fields: hasDraft ? restored : latest, conflict: null };
}

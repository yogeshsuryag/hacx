import { normalizePublication } from "./publication-match.ts";
import type { PublicationAttempt } from "./publication-types.ts";

export function restorePublicationAttempt(value: unknown, parent?: number): PublicationAttempt | null {
  if (!value || typeof value !== "object") return null;
  const attempt = (value as { attempt?: unknown }).attempt;
  if (!attempt || typeof attempt !== "object") return null;
  const record = attempt as { key?: unknown; input?: unknown };
  if (typeof record.key !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(record.key)) return null;
  try {
    const input = normalizePublication(record.input);
    if (parent === undefined ? input.action !== "submit" : input.action !== "reply" || input.id !== parent) return null;
    return { key: record.key, input };
  } catch { return null; }
}


export function hasPublicationAttempt(value: unknown): boolean {
  if (!value || typeof value !== "object" || !Object.prototype.hasOwnProperty.call(value, "attempt")) return false;
  const attempt = (value as { attempt?: unknown }).attempt;
  return attempt !== null && attempt !== undefined;
}
export function publicationDraft<T extends object>(fields: T, attempt: PublicationAttempt | null, previous: unknown, needsReview: boolean) {
  if (attempt) return { ...fields, attempt };
  if (needsReview && hasPublicationAttempt(previous))
    return { ...fields, attempt: (previous as { attempt: unknown }).attempt };
  return fields;
}

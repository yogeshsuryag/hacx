import { draftKey, normalizeDraft } from "./drafts.ts";

export function parseSharedDraft(search: string) {
  const params = new URLSearchParams(search);
  if (!params.has("share")) return null;
  const title = params.get("title") || "";
  const text = params.get("text") || "";
  const url = params.get("url") || "";
  return normalizeDraft({ title, text: [text, url].filter(Boolean).join("\n") || title, url });
}

export function sharedDraftStorageKey(username = "guest") {
  return draftKey(username);
}

import type { Item } from "./hn.ts";
import { decode } from "./hn-forms.ts";
import type { EditableFields } from "./hn-manage.ts";
import type { PublicationInput } from "./publication-types.ts";

function normalizedText(value: string) {
  return value.replace(/\r\n?/g, "\n").trim();
}

function normalizedUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

function hasNul(value: string) {
  return value.includes("\0");
}

export function normalizePublication(value: unknown): PublicationInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("Invalid publication.");
  const data = value as Record<string, unknown>;
  if (data.action === "reply") {
    if (typeof data.id !== "number" || !Number.isSafeInteger(data.id) || data.id <= 0) throw new TypeError("Invalid reply id.");
    if (typeof data.text !== "string" || hasNul(data.text)) throw new TypeError("Invalid reply text.");
    const text = normalizedText(data.text);
    if (!text || text.length > 10000) throw new TypeError("Invalid reply text.");
    return { action: "reply", id: data.id, text };
  }
  if (data.action !== "submit") throw new TypeError("Invalid publication action.");
  if (typeof data.title !== "string" || hasNul(data.title)) throw new TypeError("Invalid submission title.");
  const title = data.title.trim();
  if (!title || title.length > 80) throw new TypeError("Invalid submission title.");
  if (data.url !== undefined && typeof data.url !== "string") throw new TypeError("Invalid submission URL.");
  if (data.text !== undefined && typeof data.text !== "string") throw new TypeError("Invalid submission text.");
  const rawUrl = (data.url as string | undefined) ?? "";
  const suppliedUrl = rawUrl.trim();
  const text = normalizedText((data.text as string | undefined) ?? "");
  if (hasNul(rawUrl) || hasNul(text) || text.length > 10000) throw new TypeError("Invalid submission content.");
  if (rawUrl.length > 2048) throw new TypeError("Invalid submission URL.");
  if (suppliedUrl && !normalizedUrl(suppliedUrl)) throw new TypeError("Invalid submission URL.");
  if (suppliedUrl && text) throw new TypeError("Link submissions cannot include text.");
  return { action: "submit", title, url: suppliedUrl ? new URL(suppliedUrl).href : "", text };
}

export function sameArticle(first: string, second: string): boolean {
  const a = normalizedUrl(first), b = normalizedUrl(second);
  return a !== undefined && b !== undefined && a === b;
}

function publicBody(value: string): string | undefined {
  // These markers are ambiguous without the original edit form (notably HN's
  // lightweight emphasis, escapes, and indented code blocks).
  if (/[\\*]/.test(value) || /(?:^|\n)[ \t]{2,}\S/.test(value)) return undefined;
  const parts: string[] = [""];
  const anchors: { href: string; paragraph: number; start: number; end: number }[] = [];
  let currentAnchor: { href: string; paragraph: number; start: number } | undefined;
  let cursor = 0;
  const tags = /<[^>]*>/g;
  let match: RegExpExecArray | null;
  while ((match = tags.exec(value))) {
    parts[parts.length - 1] += decode(value.slice(cursor, match.index));
    const tag = match[0];
    const name = /^<\s*\/?\s*([a-z0-9]+)/i.exec(tag)?.[1]?.toLowerCase();
    if (!name) return undefined;
    const closing = /^<\s*\//.test(tag);
    if (["i", "em", "b", "strong", "pre", "code"].includes(name)) return undefined;
    if (name === "a") {
      if (closing) {
        if (!currentAnchor) return undefined;
        anchors.push({ ...currentAnchor, end: parts[currentAnchor.paragraph].length });
        currentAnchor = undefined;
      } else {
        if (currentAnchor) return undefined;
        const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
        if (!hrefMatch) return undefined;
        currentAnchor = { href: decode(hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3]), paragraph: parts.length - 1, start: parts[parts.length - 1].length };
      }
    } else if (name === "p" && !closing) {
      if (parts[parts.length - 1]) parts.push("");
    } else if (name === "p" && closing) {
      parts.push("");
    } else if (name === "br") {
      parts[parts.length - 1] += " ";
    } else return undefined;
    cursor = tags.lastIndex;
  }
  if (currentAnchor) return undefined;
  parts[parts.length - 1] += decode(value.slice(cursor));
  for (const anchor of anchors) {
    const visible = parts[anchor.paragraph].slice(anchor.start, anchor.end).replace(/\s+/g, " ").trim();
    if (!visible || !sameArticle(visible, anchor.href)) return undefined;
  }
  return parts.map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n\n");
}

function simpleInput(text: string) {
  if (/[\\*]/.test(text) || /(?:^|\n)[ \t]{2,}\S/.test(text)) return undefined;
  return text.split(/\n\s*\n/).map(part => part.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n\n");
}
export function publicationMatches(input: PublicationInput, item: Item, raw?: EditableFields): boolean {
  if (item.deleted) return false;
  if (input.action === "reply") {
    if (item.type !== "comment" || item.parent !== input.id) return false;
  } else {
    if (item.type !== "story" || typeof item.title !== "string" || decode(item.title).trim() !== input.title) return false;
    if (input.url) return typeof item.url === "string" && sameArticle(input.url, item.url);
    if (item.url) return false;
  }
  if (typeof raw?.text === "string") return normalizedText(raw.text) === input.text;
  if (input.text === "") return normalizedText(item.text ?? "") === "";
  if (typeof item.text !== "string") return false;
  const expected = simpleInput(input.text), body = publicBody(normalizedText(item.text));
  return expected !== undefined && body !== undefined && body === expected;
}

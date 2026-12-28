export type HighlightAnchor = { exact: string; prefix: string; suffix: string; start: number; block?: number };
export type ReaderHighlight = { id: string; storyId: number; title: string; url?: string; anchor: HighlightAnchor; note: string; created: number; updated: number };
export type StorageLike = Pick<Storage, "getItem" | "setItem">;
export type AnchorMatch = { start: number; end: number; match: "exact" | "context" | "normalized" };
export type JumpResult = "text" | "block" | "missing";

export const MAX_HIGHLIGHTS = 200;
const MAX_QUOTE = 1200, MAX_CONTEXT = 48, MAX_NOTE = 2000, MAX_TITLE = 200;
const HL_NAME = "hacx-reader-hl", HL_ACTIVE = "hacx-reader-hl-active";
type HighlightGlobal = typeof globalThis & { Highlight?: new (...ranges: Range[]) => unknown; CSS?: { highlights?: { set(k: string, v: unknown): void; delete(k: string): void } } };

export function highlightsStorageKey(owner?: string | null): string {
  const clean = typeof owner === "string" ? owner.trim().slice(0, 64) : "";
  return `hacx-reader-highlights:${clean ? `user:${encodeURIComponent(clean)}` : "guest"}`;
}
function defaultStorage(): StorageLike | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}
export function safeHighlightUrl(input?: unknown): string | undefined {
  if (typeof input !== "string" || !input.trim()) return undefined;
  try {
    const u = new URL(input.trim());
    return (u.protocol === "http:" || u.protocol === "https:") && !u.username && !u.password ? u.href : undefined;
  } catch { return undefined; }
}
const clamp = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
function validAnchor(raw: unknown): HighlightAnchor | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  const exact = clamp(a.exact, MAX_QUOTE).trim();
  if (!exact || typeof a.start !== "number" || !Number.isInteger(a.start) || a.start < 0) return null;
  const block = typeof a.block === "number" && Number.isInteger(a.block) && a.block >= 0 ? a.block : undefined;
  return { exact, prefix: clamp(a.prefix, MAX_CONTEXT), suffix: clamp(a.suffix, MAX_CONTEXT), start: a.start, ...(block !== undefined ? { block } : {}) };
}
export function parseHighlights(raw: unknown): ReaderHighlight[] {
  if (!Array.isArray(raw)) return [];
  const out: ReaderHighlight[] = [], seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>, anchor = validAnchor(e.anchor);
    if (typeof e.id !== "string" || !e.id.trim() || e.id.length > 96 || seen.has(e.id) ||
      typeof e.storyId !== "number" || !Number.isSafeInteger(e.storyId) || e.storyId < 1 ||
      typeof e.created !== "number" || !Number.isFinite(e.created) ||
      typeof e.updated !== "number" || !Number.isFinite(e.updated) || !anchor) continue;
    const url = safeHighlightUrl(e.url);
    seen.add(e.id);
    out.push({ id: e.id.trim(), storyId: e.storyId, title: clamp(e.title, MAX_TITLE).replace(/\s+/g, " ").trim(), ...(url ? { url } : {}), anchor, note: clamp(e.note, MAX_NOTE), created: e.created, updated: e.updated });
  }
  return out.sort((a, b) => b.created - a.created).slice(0, MAX_HIGHLIGHTS);
}
export function loadHighlights(owner?: string | null, storage: StorageLike | null = defaultStorage()): ReaderHighlight[] {
  if (!storage) return [];
  try { const raw = storage.getItem(highlightsStorageKey(owner)); return raw ? parseHighlights(JSON.parse(raw)) : []; } catch { return []; }
}
export function saveHighlights(owner: string | null | undefined, items: ReaderHighlight[], storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  try { storage.setItem(highlightsStorageKey(owner), JSON.stringify(parseHighlights(items))); return true; } catch { return false; }
}
export const storyHighlights = (items: ReaderHighlight[], storyId: number) => items.filter(i => i.storyId === storyId);
const makeId = () => (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `hl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export function addHighlight(
  owner: string | null | undefined,
  input: { storyId: number; title: string; url?: string; anchor: HighlightAnchor; note?: string },
  storage: StorageLike | null = defaultStorage(),
  now = Date.now(),
): { items: ReaderHighlight[]; ok: boolean; highlight?: ReaderHighlight } {
  const anchor = validAnchor(input.anchor), current = loadHighlights(owner, storage);
  if (!anchor || !Number.isSafeInteger(input.storyId) || input.storyId < 1) return { items: current, ok: false };
  const existing = current.find(h => h.storyId === input.storyId && h.anchor.exact === anchor.exact && h.anchor.start === anchor.start);
  const url = safeHighlightUrl(input.url);
  const highlight: ReaderHighlight = existing
    ? { ...existing, anchor, note: input.note !== undefined ? clamp(input.note, MAX_NOTE) : existing.note, updated: now }
    : { id: makeId(), storyId: input.storyId, title: clamp(input.title, MAX_TITLE).replace(/\s+/g, " ").trim(), ...(url ? { url } : {}), anchor, note: clamp(input.note, MAX_NOTE), created: now, updated: now };
  const next = [highlight, ...current.filter(h => h.id !== highlight.id)].slice(0, MAX_HIGHLIGHTS);
  return { items: next, ok: saveHighlights(owner, next, storage), highlight };
}
export function updateHighlightNote(owner: string | null | undefined, id: string, note: string, storage: StorageLike | null = defaultStorage(), now = Date.now()) {
  const current = loadHighlights(owner, storage);
  if (!current.some(h => h.id === id)) return { items: current, ok: false };
  const next = current.map(h => (h.id === id ? { ...h, note: clamp(note, MAX_NOTE), updated: now } : h));
  return { items: next, ok: saveHighlights(owner, next, storage) };
}
export function removeHighlight(owner: string | null | undefined, id: string, storage: StorageLike | null = defaultStorage()) {
  const current = loadHighlights(owner, storage), next = current.filter(h => h.id !== id);
  return next.length === current.length ? { items: current, ok: false } : { items: next, ok: saveHighlights(owner, next, storage) };
}
export function createAnchorFromOffsets(fullText: string, start: number, end: number, block?: number): HighlightAnchor | null {
  let s = Math.max(0, Math.min(start, fullText.length)), e = Math.max(s, Math.min(end, fullText.length));
  while (s < e && /\s/.test(fullText[s])) s++;
  while (e > s && /\s/.test(fullText[e - 1])) e--;
  const exact = fullText.slice(s, e).slice(0, MAX_QUOTE);
  if (!exact) return null;
  return { exact, prefix: fullText.slice(Math.max(0, s - MAX_CONTEXT), s), suffix: fullText.slice(s + exact.length, s + exact.length + MAX_CONTEXT), start: s, ...(block !== undefined && Number.isInteger(block) && block >= 0 ? { block } : {}) };
}
function contextScore(text: string, pos: number, len: number, anchor: HighlightAnchor): number {
  let score = 0;
  for (let i = 1; i <= anchor.prefix.length && pos - i >= 0; i++) if (text[pos - i] === anchor.prefix[anchor.prefix.length - i]) score++; else break;
  for (let i = 0; i < anchor.suffix.length && pos + len + i < text.length; i++) if (text[pos + len + i] === anchor.suffix[i]) score++; else break;
  return score * 100 + 1 / (1 + Math.abs(pos - anchor.start));
}
function normalizeWithMap(input: string) {
  let norm = "", inSpace = false;
  const starts: number[] = [], ends: number[] = [];
  for (let i = 0; i < input.length; i++) {
    if (/\s/.test(input[i])) {
      if (norm && !inSpace) { norm += " "; starts.push(i); ends.push(i + 1); inSpace = true; }
      else if (inSpace && ends.length) ends[ends.length - 1] = i + 1;
      continue;
    }
    inSpace = false; norm += input[i].toLowerCase(); starts.push(i); ends.push(i + 1);
  }
  return { norm, starts, ends };
}
export function resolveAnchor(haystack: string, anchor: HighlightAnchor): AnchorMatch | null {
  const { exact, start } = anchor;
  if (!exact || !haystack) return null;
  if (haystack.slice(start, start + exact.length) === exact) return { start, end: start + exact.length, match: "exact" };
  let best = -1, bestScore = -1, count = 0;
  for (let pos = haystack.indexOf(exact); pos !== -1; pos = haystack.indexOf(exact, pos + 1)) {
    count++;
    const score = contextScore(haystack, pos, exact.length, anchor);
    if (score > bestScore) { bestScore = score; best = pos; }
  }
  if (best !== -1) return { start: best, end: best + exact.length, match: count === 1 ? "exact" : "context" };
  const needle = exact.toLowerCase().replace(/\s+/g, " ").trim();
  if (!needle) return null;
  const { norm, starts, ends } = normalizeWithMap(haystack);
  bestScore = -1;
  for (let pos = norm.indexOf(needle); pos !== -1; pos = norm.indexOf(needle, pos + 1)) {
    const rs = starts[pos], re = ends[pos + needle.length - 1];
    const score = contextScore(haystack, rs, re - rs, anchor);
    if (score > bestScore) { bestScore = score; best = pos; }
  }
  return best === -1 ? null : { start: starts[best], end: ends[best + needle.length - 1], match: "normalized" };
}
function collectTextNodes(container: HTMLElement) {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [], offsets: number[] = [];
  let text = "";
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const v = n.textContent || "";
    if (!v) continue;
    nodes.push(n as Text); offsets.push(text.length); text += v;
  }
  return { nodes, offsets, text };
}
function nodePos(c: ReturnType<typeof collectTextNodes>, offset: number) {
  if (!c.nodes.length) return null;
  let lo = 0, hi = c.nodes.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >>> 1; if (c.offsets[mid] <= offset) lo = mid; else hi = mid - 1; }
  return { node: c.nodes[lo], offset: Math.max(0, Math.min(offset - c.offsets[lo], c.nodes[lo].data.length)) };
}
function rangeFromOffsets(c: ReturnType<typeof collectTextNodes>, start: number, end: number): Range | null {
  const a = nodePos(c, start), b = nodePos(c, end);
  if (!a || !b) return null;
  const r = document.createRange(); r.setStart(a.node, a.offset); r.setEnd(b.node, b.offset); return r;
}
function blockIndexFor(container: HTMLElement, node: Node): number | undefined {
  let el: Node | null = node.nodeType === 1 ? node : node.parentElement;
  while (el && el.parentNode !== container) el = el.parentNode;
  const idx = el ? Array.prototype.indexOf.call(container.children, el) : -1;
  return idx >= 0 ? idx : undefined;
}
const boundaryOffset = (c: HTMLElement, n: Node, o: number) => { const r = document.createRange(); r.setStart(c, 0); r.setEnd(n, o); return r.toString().length; };
export function anchorFromSelection(container: HTMLElement, selection: Selection | null): { anchor: HighlightAnchor; rect: DOMRect } | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) return null;
  const startEl = (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement) as Element | null;
  if (startEl?.closest("input,textarea,button,dialog,[contenteditable='true']")) return null;
  const collected = collectTextNodes(container);
  const anchor = createAnchorFromOffsets(collected.text, boundaryOffset(container, range.startContainer, range.startOffset), boundaryOffset(container, range.endContainer, range.endOffset), blockIndexFor(container, range.startContainer));
  const rect = anchor ? range.getBoundingClientRect() : null;
  return anchor && rect && (rect.width || rect.height) ? { anchor, rect } : null;
}
let activeFlashTimer = 0;
export function syncArticleHighlights(container: HTMLElement | null, items: ReaderHighlight[]): number {
  const g = globalThis as HighlightGlobal;
  if (!g.CSS?.highlights || !g.Highlight) return 0;
  if (!container) { g.CSS.highlights.delete(HL_NAME); return 0; }
  const c = collectTextNodes(container), ranges: Range[] = [];
  for (const item of items) { const m = resolveAnchor(c.text, item.anchor), r = m && rangeFromOffsets(c, m.start, m.end); if (r) ranges.push(r); }
  if (ranges.length) g.CSS.highlights.set(HL_NAME, new g.Highlight(...ranges)); else g.CSS.highlights.delete(HL_NAME);
  return ranges.length;
}
export function jumpToHighlight(container: HTMLElement, highlight: ReaderHighlight, headerOffset = 56): JumpResult {
  const c = collectTextNodes(container), m = resolveAnchor(c.text, highlight.anchor);
  const range = m && rangeFromOffsets(c, m.start, m.end);
  const block = range ? blockIndexFor(container, range.startContainer) : highlight.anchor.block;
  const target = (block !== undefined ? container.children[block] : null) as HTMLElement | null;
  if (!range && !target) return "missing";
  const rect = (range || target!).getBoundingClientRect();
  const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: Math.max(0, rect.top + window.scrollY - headerOffset - 16), behavior: reduce ? "instant" : "smooth" });
  const g = globalThis as HighlightGlobal;
  if (range && g.CSS?.highlights && g.Highlight) {
    g.CSS.highlights.set(HL_ACTIVE, new g.Highlight(range));
    window.clearTimeout(activeFlashTimer);
    activeFlashTimer = window.setTimeout(() => g.CSS?.highlights?.delete(HL_ACTIVE), 1600);
  }
  if (target) { target.tabIndex = -1; target.focus({ preventScroll: true }); }
  return range ? "text" : "block";
}

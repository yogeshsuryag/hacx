export type HighlightAnchor = { exact: string; prefix: string; suffix: string; start: number; block?: number };
export type ReaderHighlight = { id: string; storyId: number; title: string; url?: string; anchor: HighlightAnchor; note: string; created: number; updated: number };
export type StorageLike = Pick<Storage, "getItem" | "setItem">;
export type AnchorMatch = { start: number; end: number; match: "exact" | "context" | "normalized" };
export type JumpResult = "text" | "block" | "missing";
export type SelectionRect = { left: number; top: number; right: number; bottom: number; width: number; height: number };
export type SelectionBarOptions = {
  viewportWidth: number;
  viewportHeight: number;
  headerBottom?: number;
  offsetLeft?: number;
  offsetTop?: number;
  barWidth?: number;
  barHeight?: number;
  coarse?: boolean;
  firstTop?: number;
  lastBottom?: number;
  margin?: number;
  safeBottom?: number;
};

export const MAX_HIGHLIGHTS = 200;
const MAX_QUOTE = 1200, MAX_CONTEXT = 48, MAX_NOTE = 2000, MAX_TITLE = 200, MAX_AUTHOR = 120;
const HL_NAME = "hacx-reader-hl", HL_ACTIVE = "hacx-reader-hl-active";
const EXCLUDED_SELECTION = "input,textarea,button,select,dialog,[contenteditable='true'],[contenteditable=''],[contenteditable='plaintext-only'],.rh-selection-bar,.rh-panel,.reader-byline,.reader-error,.article-skeleton,.reader-end,.reader-narration,.post-sheet";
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
/** Returns a sanitized article author, excluding URLs and source hostnames. Never substitute an HN submitter. */
export function cleanArticleAuthor(author?: unknown, url?: unknown): string | undefined {
  if (typeof author !== "string") return undefined;
  const value = author.replace(/\s+/g, " ").trim().slice(0, MAX_AUTHOR).trim();
  if (!value || /^https?:\/\//i.test(value) || value.includes("://")) return undefined;
  const safe = safeHighlightUrl(url);
  if (safe) {
    try {
      const host = new URL(safe).hostname.toLowerCase().replace(/^www\./, "");
      const candidate = value.toLowerCase().replace(/^@/, "").replace(/^www\./, "");
      if (host && candidate === host) return undefined;
    } catch { /* ignore invalid url */ }
  }
  return value;
}
/** Resolves the article body element without falling back to header/byline/error chrome inside `.reader-article`. */
export function findContentRoot(el: HTMLElement | null): HTMLElement | null {
  if (!el) return null;
  if (el.classList?.contains("reader-content")) return el;
  const body = el.querySelector<HTMLElement>(".reader-content");
  if (body) return body;
  if (el.classList?.contains("reader-article")) return null;
  return el;
}
/** Clamps the floating selection bar inside the visual viewport, avoiding sticky headers and iOS native callouts. */
export function selectionBarPosition(rect: SelectionRect, opts: SelectionBarOptions): { left: number; top: number } {
  const margin = opts.margin ?? 8;
  const safeBottom = opts.safeBottom ?? 12;
  const offsetLeft = Number.isFinite(opts.offsetLeft) ? opts.offsetLeft! : 0;
  const offsetTop = Number.isFinite(opts.offsetTop) ? opts.offsetTop! : 0;
  const vw = Math.max(1, Number.isFinite(opts.viewportWidth) ? opts.viewportWidth : 320);
  const vh = Math.max(1, Number.isFinite(opts.viewportHeight) ? opts.viewportHeight : 568);
  const headerBottom = Number.isFinite(opts.headerBottom) ? Math.max(0, opts.headerBottom!) : 56;
  const barWidth = Math.max(1, Math.min(vw - margin * 2, opts.barWidth ?? 216));
  const barHeight = Math.max(44, opts.barHeight ?? 52);
  const halfW = barWidth / 2;
  const minLeft = offsetLeft + margin + halfW;
  const maxLeft = Math.max(minLeft, offsetLeft + vw - margin - halfW);
  const rawCenter = rect.left + rect.width / 2;
  const left = Math.round(Math.max(minLeft, Math.min(maxLeft, rawCenter)));

  const firstTop = Number.isFinite(opts.firstTop) ? opts.firstTop! : rect.top;
  const lastBottom = Number.isFinite(opts.lastBottom) ? opts.lastBottom! : rect.bottom;
  const minTop = Math.max(headerBottom + margin, offsetTop + margin);
  const maxTop = Math.max(minTop, offsetTop + vh - safeBottom - barHeight);
  const above = firstTop - barHeight - (opts.coarse ? 16 : 10);
  const below = lastBottom + (opts.coarse ? 24 : 10);

  let top: number;
  if (opts.coarse) {
    if (below <= maxTop) top = below;
    else if (above >= minTop) top = above;
    else top = maxTop;
  } else {
    if (above >= minTop) top = above;
    else if (below <= maxTop) top = below;
    else top = Math.max(minTop, Math.min(maxTop, below));
  }
  return { left, top: Math.round(Math.max(minTop, Math.min(maxTop, top))) };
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
const boundaryOffset = (c: HTMLElement, n: Node, o: number) => {
  const r = document.createRange();
  r.setStart(c, 0);
  r.setEnd(n, o);
  return r.toString().length;
};
function nodeElement(node: Node): Element | null {
  return (node.nodeType === 1 ? node : node.parentElement) as Element | null;
}
function isExcludedElement(el: Element | null): boolean {
  if (!el) return false;
  if ((el as HTMLElement).isContentEditable) return true;
  return !!el.closest(EXCLUDED_SELECTION);
}
function measureRangeRects(range: Range): { rect: DOMRect; firstTop: number; lastBottom: number } | null {
  const clientRects = Array.from(range.getClientRects?.() ?? []).filter(r => r.width > 0 || r.height > 0);
  if (clientRects.length > 0) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const r of clientRects) {
      if (r.left < left) left = r.left;
      if (r.top < top) top = r.top;
      if (r.right > right) right = r.right;
      if (r.bottom > bottom) bottom = r.bottom;
    }
    const rect = new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
    return { rect, firstTop: clientRects[0].top, lastBottom: clientRects[clientRects.length - 1].bottom };
  }
  const rect = range.getBoundingClientRect();
  return rect && (rect.width > 0 || rect.height > 0) ? { rect, firstTop: rect.top, lastBottom: rect.bottom } : null;
}
export function anchorFromSelection(container: HTMLElement, selection: Selection | null): { anchor: HighlightAnchor; rect: DOMRect; firstTop: number; lastBottom: number } | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  try {
    const range = selection.getRangeAt(0);
    if (!container.contains(range.startContainer) || !container.contains(range.endContainer) || !container.contains(range.commonAncestorContainer)) return null;
    if (isExcludedElement(nodeElement(range.startContainer)) || isExcludedElement(nodeElement(range.endContainer))) return null;
    const collected = collectTextNodes(container);
    const startOffset = boundaryOffset(container, range.startContainer, range.startOffset);
    const endOffset = boundaryOffset(container, range.endContainer, range.endOffset);
    const anchor = createAnchorFromOffsets(collected.text, startOffset, endOffset, blockIndexFor(container, range.startContainer));
    if (!anchor) return null;
    const measured = measureRangeRects(range);
    return measured ? { anchor, ...measured } : null;
  } catch {
    return null;
  }
}
let activeFlashTimer = 0;
export function syncArticleHighlights(container: HTMLElement | null, items: ReaderHighlight[]): number {
  const g = globalThis as HighlightGlobal;
  if (!g.CSS?.highlights || !g.Highlight) return 0;
  if (!container) {
    if (typeof window !== "undefined") window.clearTimeout(activeFlashTimer);
    activeFlashTimer = 0;
    g.CSS.highlights.delete(HL_NAME);
    g.CSS.highlights.delete(HL_ACTIVE);
    return 0;
  }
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
  const measured = range ? measureRangeRects(range) : null;
  const rect = measured?.rect ?? target!.getBoundingClientRect();
  const top = Math.max(0, rect.top + window.scrollY - headerOffset - 16);
  const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  try {
    window.scrollTo({ top, behavior: reduce ? "auto" : "smooth" });
  } catch {
    window.scrollTo(0, top);
  }
  const g = globalThis as HighlightGlobal;
  if (range && g.CSS?.highlights && g.Highlight) {
    g.CSS.highlights.set(HL_ACTIVE, new g.Highlight(range));
    window.clearTimeout(activeFlashTimer);
    activeFlashTimer = window.setTimeout(() => g.CSS?.highlights?.delete(HL_ACTIVE), 1600);
  }
  if (target) {
    const addedTabIndex = !target.hasAttribute("tabindex");
    if (addedTabIndex) {
      target.tabIndex = -1;
      target.addEventListener("blur", () => { target.removeAttribute("tabindex"); }, { once: true });
    }
    target.focus({ preventScroll: true });
  }
  return range ? "text" : "block";
}

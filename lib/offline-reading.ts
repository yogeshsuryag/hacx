import type { ArticleData } from "./link-preview.ts";

export const OFFLINE_READING_KEY = "hacx-offline-reading-v1";
export const OFFLINE_READING_EVENT = "hacx-offline-reading-change";
export const OFFLINE_MAX_ARTICLES = 20;
export const OFFLINE_MAX_ARTICLE_BYTES = 180_000;
export const OFFLINE_MAX_TOTAL_BYTES = 1_500_000;

export type OfflineArticle = {
  id: number; title: string; author: string; content: string; url: string; site: string;
  words?: number; image?: string; excerpt?: string; savedAt: number; bytes: number;
};
export type OfflineReadingStore = { v: 1; entries: OfflineArticle[] };
export type StorageLike = Pick<Storage, "getItem" | "setItem"> & Partial<Pick<Storage, "removeItem">>;
export type OfflineSaveResult = { ok: true; entry: OfflineArticle; evicted: number[] } | { ok: false; error: string };

const encoder = new TextEncoder();
const ENVELOPE_BYTES = encoder.encode('{"v":1,"entries":[]}').byteLength;
const UNSAFE_TAG = /<(?:script|iframe|object|form|style|embed|template|svg|math|link|meta|base|input|textarea|select|button|applet|frame|frameset|noscript)\b/i;
const UNSAFE_ATTR = /<[^>]*[\s/]+(?:on[a-z]+|srcdoc)\s*=/i;
const UNSAFE_URL_ATTR = /(?:href|src|srcset|action|formaction|poster|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const UNSAFE_SCHEME = /^(?:javascript|data|vbscript):/i;
const PRIVATE_PATH = /^\/(?:api\/(?:account|social|notifications|push|notes|find|connect|messages)|auth)(?:\/|$)/i;
const SENSITIVE_PARAM = /^(?:token|access_token|id_token|refresh_token|api_?key|secret|password|passwd|session(?:_id)?|sid|cookie|auth|sig|signature)$/i;
const SENSITIVE_HASH = /(?:^|[#&])(?:access_token|id_token|refresh_token|token|secret|password|session(?:_id)?|sid|auth)=/i;

const defaultStorage = (): StorageLike | undefined => {
  try { return typeof localStorage !== "undefined" ? localStorage : undefined; } catch { return undefined; }
};
const notify = () => { if (typeof window !== "undefined") window.dispatchEvent(new Event(OFFLINE_READING_EVENT)); };
export const utf8Bytes = (value: string): number => encoder.encode(value).byteLength;

function decodeEntities(value: string): string {
  return value.replace(/&#x([0-9a-f]+);?|&#([0-9]+);?/gi, (_, hex?: string, dec?: string) => {
    const code = Number.parseInt(hex || dec || "", hex ? 16 : 10);
    return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

function hasUnsafeHTML(html: string): boolean {
  if (UNSAFE_TAG.test(html) || UNSAFE_ATTR.test(html)) return true;
  UNSAFE_URL_ATTR.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = UNSAFE_URL_ATTR.exec(html))) {
    const raw = (match[1] ?? match[2] ?? match[3] ?? "").trim();
    const candidate = decodeEntities(raw).replace(/[\u0000-\u0020]+/g, "");
    if (UNSAFE_SCHEME.test(candidate)) return true;
  }
  return false;
}

function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { name?: unknown; code?: unknown; message?: unknown };
  return err.name === "QuotaExceededError" || err.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    err.code === 22 || err.code === 1014 || /quota/i.test(String(err.message || ""));
}

function blockedIPv4(address: string) {
  const [a, b] = address.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 0 || b === 168 || b === 88)) ||
    (a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0);
}

function privateHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (/^(localhost|.+\.localhost|.+\.(local|internal|home|lan|test|invalid))$/.test(host)) return true;
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host)) return blockedIPv4(host);
  if (!host.includes(":")) return false;
  const second = host.startsWith("2001:") ? Number.parseInt(host.split(":")[1] || "0", 16) : Infinity;
  return host === "::" || host === "::1" || /^f[cd]/.test(host) || /^fe[89ab]/.test(host) || /^ff/.test(host) ||
    second <= 0x1ff || host.startsWith("2001:db8:") || host.startsWith("2002:") ||
    host.startsWith("3fff:") || host.startsWith("100:") || host.startsWith("64:ff9b:") || host.startsWith("::ffff:");
}

export function isPublicArticleURL(input: unknown, httpsOnly = false): string | undefined {
  if (typeof input !== "string" || !input.trim()) return undefined;
  try {
    const u = new URL(input);
    const protocolOk = httpsOnly ? u.protocol === "https:" : u.protocol === "https:" || u.protocol === "http:";
    if (!protocolOk || u.username || u.password || (u.port && u.port !== "80" && u.port !== "443") ||
        privateHost(u.hostname) || PRIVATE_PATH.test(u.pathname) ||
        u.searchParams.get("action") === "notifications" || SENSITIVE_HASH.test(u.hash)) return undefined;
    for (const key of u.searchParams.keys()) {
      if (SENSITIVE_PARAM.test(key)) return undefined;
    }
    return u.href;
  } catch { return undefined; }
}

const clean = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "";
const validId = (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0;
const totalBytes = (entries: readonly OfflineArticle[]) => entries.reduce((sum, entry) => sum + entry.bytes, 0);
const storeBytes = (entries: readonly OfflineArticle[]) =>
  ENVELOPE_BYTES + entries.reduce((sum, entry, index) => sum + entry.bytes + (index > 0 ? 1 : 0), 0);

// Explicit field allowlist guarantees no credentials, tokens, or private data enter storage.
function normalizeEntry(id: unknown, raw: unknown, savedAt: unknown): OfflineArticle | undefined {
  if (!validId(id) || !raw || typeof raw !== "object" || typeof savedAt !== "number" || !Number.isFinite(savedAt) || savedAt <= 0) return undefined;
  const input = raw as Record<string, unknown>;
  const url = isPublicArticleURL(input.url);
  if (!url || typeof input.content !== "string" || !input.content.trim() || hasUnsafeHTML(input.content)) return undefined;
  const site = clean(input.site, 120) || new URL(url).hostname.replace(/^www\./, "");
  const words = typeof input.words === "number" && Number.isFinite(input.words) && input.words > 0 ? Math.floor(input.words) : undefined;
  const image = isPublicArticleURL(input.image, true);
  const excerpt = clean(input.excerpt, 300) || undefined;
  const entry: OfflineArticle = {
    id, title: clean(input.title, 300) || site, author: clean(input.author, 120), content: input.content, url, site,
    ...(words ? { words } : {}), ...(image ? { image } : {}), ...(excerpt ? { excerpt } : {}),
    savedAt: Math.floor(savedAt), bytes: 0,
  };
  const rawBytes = utf8Bytes(JSON.stringify(entry)) - 1;
  const digits = String(rawBytes + String(rawBytes).length).length;
  entry.bytes = rawBytes + digits;
  if (String(entry.bytes).length !== digits) entry.bytes = rawBytes + String(entry.bytes).length;
  return entry.bytes <= OFFLINE_MAX_ARTICLE_BYTES ? entry : undefined;
}

function writeStore(storage: StorageLike, entries: OfflineArticle[]): { ok: true } | { ok: false; quota: boolean } {
  try {
    storage.setItem(OFFLINE_READING_KEY, JSON.stringify({ v: 1, entries } satisfies OfflineReadingStore));
    return { ok: true };
  } catch (error) { return { ok: false, quota: isQuotaError(error) }; }
}

function deleteStore(storage: StorageLike): boolean {
  try {
    if (typeof storage.removeItem === "function") {
      storage.removeItem(OFFLINE_READING_KEY);
      return true;
    }
    return writeStore(storage, []).ok;
  } catch { return false; }
}

export function listOfflineArticles(storage: StorageLike | undefined = defaultStorage()): OfflineArticle[] {
  if (!storage) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(storage.getItem(OFFLINE_READING_KEY) || "null"); } catch { return []; }
  if (!parsed || typeof parsed !== "object" || (parsed as OfflineReadingStore).v !== 1 || !Array.isArray((parsed as OfflineReadingStore).entries)) return [];
  const seen = new Set<number>();
  const valid: OfflineArticle[] = [];
  for (const item of (parsed as OfflineReadingStore).entries) {
    if (!item || typeof item !== "object") continue;
    const entry = normalizeEntry((item as OfflineArticle).id, item, (item as OfflineArticle).savedAt);
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    valid.push(entry);
  }
  valid.sort((a, b) => b.savedAt - a.savedAt);
  const bounded: OfflineArticle[] = [];
  for (const entry of valid) {
    if (bounded.length >= OFFLINE_MAX_ARTICLES || storeBytes([...bounded, entry]) > OFFLINE_MAX_TOTAL_BYTES) break;
    bounded.push(entry);
  }
  return bounded;
}

export const getOfflineArticle = (id: number, storage: StorageLike | undefined = defaultStorage()): OfflineArticle | undefined =>
  validId(id) ? listOfflineArticles(storage).find(entry => entry.id === id) : undefined;

export const isArticleSavedOffline = (id: number, storage: StorageLike | undefined = defaultStorage()): boolean =>
  !!getOfflineArticle(id, storage);

export function saveOfflineArticle(id: number, article: ArticleData, storage: StorageLike | undefined = defaultStorage(), now = Date.now()): OfflineSaveResult {
  if (!storage) return { ok: false, error: "Offline storage is unavailable." };
  if (!validId(id) || !article || typeof article !== "object") return { ok: false, error: "Article cannot be saved offline." };
  if (!isPublicArticleURL(article.url)) return { ok: false, error: "Only public articles can be saved offline." };
  if (typeof article.content !== "string" || !article.content.trim()) return { ok: false, error: "No readable content to save." };
  if (hasUnsafeHTML(article.content)) return { ok: false, error: "Article content failed safety check." };
  const entry = normalizeEntry(id, article, now);
  if (!entry) return { ok: false, error: "Article is too large to save offline." };
  const next = [entry, ...listOfflineArticles(storage).filter(item => item.id !== id)];
  const evicted: number[] = [];
  while (next.length > OFFLINE_MAX_ARTICLES || storeBytes(next) > OFFLINE_MAX_TOTAL_BYTES) {
    const removed = next.pop();
    if (removed) evicted.push(removed.id);
  }
  let written = writeStore(storage, next);
  while (!written.ok && written.quota && next.length > 1) {
    const removed = next.pop();
    if (removed) evicted.push(removed.id);
    written = writeStore(storage, next);
  }
  if (!written.ok) {
    return {
      ok: false,
      error: written.quota
        ? "Device storage is full. Remove a saved article and try again."
        : "Offline storage is unavailable.",
    };
  }
  notify();
  return { ok: true, entry, evicted };
}

export function removeOfflineArticle(id: number, storage: StorageLike | undefined = defaultStorage()): boolean {
  if (!storage || !validId(id)) return false;
  const current = listOfflineArticles(storage);
  const next = current.filter(entry => entry.id !== id);
  if (next.length === current.length) return false;
  const saved = next.length === 0 ? deleteStore(storage) : writeStore(storage, next).ok;
  if (!saved) return false;
  notify();
  return true;
}

export function clearOfflineArticles(storage: StorageLike | undefined = defaultStorage()): boolean {
  if (!storage || !deleteStore(storage)) return false;
  notify();
  return true;
}

export const offlineStorageUsage = (entries: readonly OfflineArticle[]) => ({
  count: entries.length, bytes: totalBytes(entries), maxCount: OFFLINE_MAX_ARTICLES, maxBytes: OFFLINE_MAX_TOTAL_BYTES,
});

export function formatOfflineBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

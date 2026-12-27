import { requestInFlight } from "./request-inflight.ts";
import { attributes } from "./hn-forms.ts";
import { plain } from "./hn.ts";
import { devFixtureURL, devFixtureValidator } from "./frame.ts";
import { limitedHTML } from "./limited-html.ts";
import { isChallengePage } from "./proxy.ts";
import { dropMatchingLeadingH1, extract, fetchValidatedResponse, readBody, safeReaderURL } from "./reader.ts";
import type { PersistentCache } from "./persistent-cache.ts";

/**
 * Round 19: one server-side look at a story URL drives both its X-style card
 * and the native Article view. The fetch reuses the Reader/frame SSRF guard
 * (validated per redirect hop, 5s timeout, 2 MiB body cap); callers key it by
 * post id only and never pass a URL from the client.
 */
export type LinkKind = "article" | "link";
export type LinkPreview = {
  kind: LinkKind;
  url: string;
  site: string;
  title?: string;
  description?: string;
  image?: string;
  words?: number;
};
export type ArticleData = { title: string; author: string; content: string; url: string; site: string; words?: number; image?: string; excerpt?: string };
/** `transient`: the fetch failed; cache briefly in memory only, never in D1 or at the edge. */
export type LinkResult = { preview: LinkPreview; article?: ArticleData; transient?: boolean };

/** A long read has clear main content of at least this many words. */
export const ARTICLE_MIN_WORDS = 600;
export const LINK_CACHE_VERSION = 3;
// Hosts and paths that are apps, code, docs, video or files: always a compact
// card and the in-app browser, however much text they carry.
const NON_ARTICLE_HOST = /(^|\.)(github\.com|gitlab\.com|bitbucket\.org|sourcehut\.org|youtube\.com|youtu\.be|vimeo\.com|twitch\.tv|apps\.apple\.com|play\.google\.com|chromewebstore\.google\.com|npmjs\.com|pypi\.org|crates\.io|huggingface\.co|readthedocs\.io|x\.com|twitter\.com|reddit\.com|news\.ycombinator\.com)$/i;
const NON_ARTICLE_PATH = /\.(pdf|zip|png|jpe?g|gif|mp4|mov|webm|mp3)$/i;

export function site(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

export function wordCount(html: string) {
  return plain(html).split(/\s+/).filter(word => /\w/.test(word)).length;
}

export function isNonArticleTarget(url: string) {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return true; }
  return NON_ARTICLE_HOST.test(parsed.hostname) || /^docs?\./i.test(parsed.hostname) || /\/docs?\//i.test(parsed.pathname) || NON_ARTICLE_PATH.test(parsed.pathname);
}

/** Pure decision used by the endpoint and unit tests. */
export function classifyLink(input: { url: string; words: number; blocks: number; ogType?: string }): LinkKind {
  if (isNonArticleTarget(input.url)) return "link";
  if (/^(video|music|product|profile|book)/i.test(input.ogType || "")) return "link";
  return input.words >= ARTICLE_MIN_WORDS && input.blocks >= 4 ? "article" : "link";
}

function meta(html: string) {
  const values: Record<string, string> = {};
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const a = attributes(tag), key = (a.property || a.name || "").toLowerCase();
    if (key && a.content && !(key in values)) values[key] = a.content;
  }
  return values;
}

type LdJson = { title?: string; description?: string; author?: string; image?: string };

function readJsonLd(html: string): LdJson {
  const out: LdJson = {};
  const imageOf = (val: unknown): string | undefined => {
    if (typeof val === "string") return val;
    if (Array.isArray(val)) return imageOf(val[0]);
    if (val && typeof val === "object") {
      const obj = val as { url?: unknown; contentUrl?: unknown };
      if (typeof obj.url === "string") return obj.url;
      if (typeof obj.contentUrl === "string") return obj.contentUrl;
    }
  };
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    const obj = node as Record<string, unknown>;
    if (!out.title && typeof obj.headline === "string") out.title = obj.headline;
    if (!out.title && typeof obj.name === "string" && typeof obj["@type"] === "string" && /article|news|blog|posting|webpage/i.test(obj["@type"])) out.title = obj.name;
    if (!out.description && typeof obj.description === "string") out.description = obj.description;
    if (!out.image) out.image = imageOf(obj.image) || imageOf(obj.thumbnailUrl);
    if (!out.author && obj.author) {
      const a = Array.isArray(obj.author) ? obj.author[0] : obj.author;
      if (typeof a === "string") out.author = a;
      else if (a && typeof a === "object" && typeof (a as { name?: unknown }).name === "string") out.author = (a as { name: string }).name;
    }
    if (Array.isArray(obj["@graph"])) visit(obj["@graph"]);
  };
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    const raw = m[1]?.trim();
    if (!raw || raw.length > 100_000) continue;
    try { visit(JSON.parse(raw)); } catch { /* ignore malformed JSON-LD */ }
  }
  return out;
}

const publicImage = (href: string) => href.startsWith("https://") && !!safeReaderURL(href);

const COVER_KEYS = ["og:image", "og:image:url", "og:image:secure_url", "twitter:image", "twitter:image:src", "twitter:image:url"];

function linkHref(html: string, rels: string[]) {
  const want = new Set(rels);
  let fallback: string | undefined;
  let bestSize = 0;
  for (const tag of html.match(/<link\b[^>]*>/gi) || []) {
    const a = attributes(tag), rel = (a.rel || "").toLowerCase().trim(), href = a.href;
    if (!href || !rel) continue;
    const tokens = rel.split(/\s+/);
    if (!want.has(rel) && !tokens.some(token => want.has(token))) continue;
    if (tokens.includes("image_src")) return href;
    const sizes = Math.max(0, ...((a.sizes || "").match(/\d+/g) || []).map(Number));
    if (tokens.includes("apple-touch-icon") || tokens.includes("apple-touch-icon-precomposed")) return href;
    if (sizes >= 128 && sizes > bestSize) { bestSize = sizes; fallback = href; }
    else if (!fallback && /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(href)) fallback = href;
  }
  return fallback;
}

/** Resolve a cover URL against the page, upgrading http:// and // to https. */
export function resolveCover(raw: string, base: string, allowImage: (href: string) => boolean = publicImage): string | undefined {
  try {
    const resolved = new URL(raw, base);
    const candidates = [resolved.href];
    if (resolved.protocol === "http:") {
      const upgraded = new URL(resolved.href);
      upgraded.protocol = "https:";
      candidates.unshift(upgraded.href);
    }
    for (const href of candidates) if (allowImage(href)) return href;
  } catch { /* bad image URL */ }
}

function coverImage(html: string, m: Record<string, string>, base: string, allowImage: (href: string) => boolean, ldImage?: string) {
  for (const key of COVER_KEYS) {
    if (m[key]) {
      const href = resolveCover(m[key], base, allowImage);
      if (href) return href;
    }
  }
  if (ldImage) {
    const href = resolveCover(ldImage, base, allowImage);
    if (href) return href;
  }
  const linked = linkHref(html, ["image_src", "apple-touch-icon", "apple-touch-icon-precomposed", "icon", "shortcut icon"]);
  return linked ? resolveCover(linked, base, allowImage) : undefined;
}

/** Parses an already-fetched page. `allowImage` decides which cover URLs pass. */
export function readLink(html: string, url: string, allowImage: (href: string) => boolean = publicImage, base = url): LinkResult {
  const m = meta(html);
  const ld = readJsonLd(html);
  const host = site(url);
  const extracted = isNonArticleTarget(url) ? { title: html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, "").trim() || "", author: "", content: "" } : extract(html, url);
  const words = extracted.content ? wordCount(extracted.content) : 0;
  const blocks = (extracted.content.match(/<(p|h[1-4]|blockquote|pre|figure)>/g) || []).length;
  const kind = classifyLink({ url, words, blocks, ogType: m["og:type"] });
  const image = coverImage(html, m, base, allowImage, ld.image);
  const headline = plain(m["og:title"] || m["twitter:title"] || ld.title || m.title || extracted.title);
  // The source has a dedicated label in both the card and the reader.
  const suffix = headline.match(/\s+\|\s+([^|]+)$/);
  const brand = suffix?.[1].toLowerCase();
  const repeated = brand && (brand === host || brand === plain(m["og:site_name"]).toLowerCase());
  const title = (suffix && repeated ? headline.slice(0, suffix.index) : headline).slice(0, 300) || undefined;
  const description = plain(m["og:description"] || m.description || m["twitter:description"] || ld.description || "").slice(0, 300) || undefined;
  const preview: LinkPreview = { kind, url, site: host, ...(title ? { title } : {}), ...(description ? { description } : {}), ...(image ? { image } : {}), ...(words ? { words } : {}) };
  const displayTitle = title || extracted.title || host;
  // Classify on the full extract, then drop a title-matching leading h1 from the body only.
  const body = extracted.content ? dropMatchingLeadingH1(extracted.content, displayTitle) : "";
  const excerpt = description || plain(body || extracted.content).slice(0, 280);
  const article = body ? { title: displayTitle, author: plain(m.author || m["article:author"] || ld.author || extracted.author || ""), content: body, url, site: host, words, ...(image ? { image } : {}), ...(excerpt ? { excerpt } : {}) } : undefined;
  return { preview, ...(article ? { article } : {}) };
}

/** Bounded per-post cache (same shape and TTL as the frame cache). */
const cache = new Map<number, { value: LinkResult; expires: number; version: number }>();
let cacheVersion = 0;
let clearedAtVersion = 0;

// Dev-only stand-ins: the offline fixture serves loopback pages for these ids.
const devPages: Record<number, string> = { 1987: "/e2e/long-read", 1988: "/e2e/frame-ok", 1989: "/e2e/frame-deny" };

const LINK_TTL_MS = 6 * 60 * 60 * 1000;
const TRANSIENT_TTL_MS = 10 * 60 * 1000;

/** Test hook: forget the in-memory L1. */
export function clearLinkCache() { cache.clear(); requestInFlight().links.clear(); clearedAtVersion = ++cacheVersion; }

export async function inspectLink(id: number, source: string, fetcher: typeof fetch = fetch, store?: PersistentCache, retryTransient = false): Promise<LinkResult> {
  const inFlight = requestInFlight().links;
  const hit = cache.get(id);
  if (hit && hit.expires > Date.now() && !(retryTransient && hit.value.transient)) return hit.value;
  const pending = inFlight.get(id);
  if (pending) return pending as Promise<LinkResult>;
  const version = ++cacheVersion;
  const run = (async () => {
    const devPage = import.meta.env?.DEV === true ? devPages[id] : undefined;
    const fixture = devPage ? devFixtureURL(source, devPage) : undefined;
    const fixtureOrigin = fixture ? new URL(fixture).origin : undefined;
    const remember = (value: LinkResult, ttl: number) => {
      if (version > clearedAtVersion && (cache.get(id)?.version ?? 0) <= version) {
        if (cache.size >= 500) cache.clear();
        cache.set(id, { value, expires: Date.now() + ttl, version });
      }
      return value;
    };
    const persisted = await store?.get<LinkResult>(id, `link-v${LINK_CACHE_VERSION}`);
    if (persisted?.preview) return remember(persisted, LINK_TTL_MS);
    let result: LinkResult;
    try {
      const { response, url } = await fetchValidatedResponse(fixture || source, {
        fetcher,
        timeoutMs: 5000,
        validate: fixture ? devFixtureValidator(fixture) : safeReaderURL,
      });
      // Non-OK upstream responses or bot challenges must stay out of D1 and the edge cache.
      if (!response.ok || isChallengePage(response)) {
        await response.body?.cancel().catch(() => {});
        throw new Error("Upstream unavailable.");
      }
      const isHtml = /^(text\/html|application\/xhtml\+xml)(?:;|$)/i.test(response.headers.get("content-type") || "");
      const html = !isHtml
        ? (await response.body?.cancel().catch(() => {}), "")
        : isNonArticleTarget(fixture ? source : url.href)
          ? await limitedHTML(response, AbortSignal.timeout(5000))
          : await readBody(response);
      if (isChallengePage(response, html)) {
        throw new Error("Upstream challenge.");
      }
      // Cards and the Article view always show the story's public URL.
      result = readLink(html, fixture ? source : url.href, href => publicImage(href) || (!!fixtureOrigin && new URL(href).origin === fixtureOrigin), url.href);
    } catch {
      // Extraction failure: a compact, domain-only card and the browser.
      result = { preview: { kind: "link", url: source, site: site(source) }, transient: true };
      return remember(result, TRANSIENT_TTL_MS);
    }
    await store?.put(id, `link-v${LINK_CACHE_VERSION}`, result, LINK_TTL_MS);
    return remember(result, LINK_TTL_MS);
  })().finally(() => { if (inFlight.get(id) === run) inFlight.delete(id); });
  inFlight.set(id, run);
  return run;
}

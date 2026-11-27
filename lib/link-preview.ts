import { attributes } from "./hn-forms.ts";
import { plain } from "./hn.ts";
import { devFixtureURL, devFixtureValidator } from "./frame.ts";
import { extract, fetchValidatedResponse, readBody, safeReaderURL } from "./reader.ts";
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
export type ArticleData = { title: string; author: string; content: string; url: string; site: string; image?: string; excerpt?: string };
/** `transient`: the fetch failed; cache briefly in memory only, never in D1 or at the edge. */
export type LinkResult = { preview: LinkPreview; article?: ArticleData; transient?: boolean };

/** A long read has clear main content of at least this many words. */
export const ARTICLE_MIN_WORDS = 600;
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

/** Pure decision used by the endpoint and unit tests. */
export function classifyLink(input: { url: string; words: number; blocks: number; ogType?: string }): LinkKind {
  let parsed: URL;
  try { parsed = new URL(input.url); } catch { return "link"; }
  if (NON_ARTICLE_HOST.test(parsed.hostname) || /^docs?\./i.test(parsed.hostname) || /\/docs?\//i.test(parsed.pathname) || NON_ARTICLE_PATH.test(parsed.pathname)) return "link";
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

const publicImage = (href: string) => href.startsWith("https://") && !!safeReaderURL(href);

const COVER_KEYS = ["og:image", "og:image:url", "og:image:secure_url", "twitter:image", "twitter:image:src", "twitter:image:url"];

function linkHref(html: string, rels: string[]) {
  const want = new Set(rels);
  let fallback: string | undefined;
  let bestSize = 0;
  for (const tag of html.match(/<link\b[^>]*>/gi) || []) {
    const a = attributes(tag), rel = (a.rel || "").toLowerCase(), href = a.href;
    if (!href || !want.has(rel)) continue;
    if (rel === "image_src") return href;
    const sizes = Math.max(0, ...((a.sizes || "").match(/\d+/g) || []).map(Number));
    if (rel.startsWith("apple-touch-icon")) return href;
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

function coverImage(html: string, m: Record<string, string>, base: string, allowImage: (href: string) => boolean) {
  for (const key of COVER_KEYS) {
    if (m[key]) {
      const href = resolveCover(m[key], base, allowImage);
      if (href) return href;
    }
  }
  const linked = linkHref(html, ["image_src", "apple-touch-icon", "apple-touch-icon-precomposed", "icon", "shortcut icon"]);
  return linked ? resolveCover(linked, base, allowImage) : undefined;
}

/** Parses an already-fetched page. `allowImage` decides which cover URLs pass. */
export function readLink(html: string, url: string, allowImage: (href: string) => boolean = publicImage, base = url): LinkResult {
  const m = meta(html);
  const host = site(url);
  const extracted = extract(html, url);
  const words = extracted.content ? wordCount(extracted.content) : 0;
  const blocks = (extracted.content.match(/<(p|h[1-4]|blockquote|pre|figure)>/g) || []).length;
  const kind = classifyLink({ url, words, blocks, ogType: m["og:type"] });
  const image = coverImage(html, m, base, allowImage);
  const title = plain(m["og:title"] || m["twitter:title"] || extracted.title).slice(0, 300) || undefined;
  const description = plain(m["og:description"] || m.description || m["twitter:description"] || "").slice(0, 300) || undefined;
  const preview: LinkPreview = { kind, url, site: host, ...(title ? { title } : {}), ...(description ? { description } : {}), ...(image ? { image } : {}), ...(words ? { words } : {}) };
  const excerpt = description || plain(extracted.content).slice(0, 280);
  const article = extracted.content ? { title: title || extracted.title || host, author: plain(m.author || m["article:author"] || extracted.author || ""), content: extracted.content, url, site: host, ...(image ? { image } : {}), ...(excerpt ? { excerpt } : {}) } : undefined;
  return { preview, ...(article ? { article } : {}) };
}

/** Bounded per-post cache (same shape and TTL as the frame cache). */
const cache = new Map<number, { value: LinkResult; expires: number }>();
const inFlight = new Map<number, Promise<LinkResult>>();

// Dev-only stand-ins: the offline fixture serves loopback pages for these ids.
const devPages: Record<number, string> = { 1987: "/e2e/long-read", 1988: "/e2e/frame-ok", 1989: "/e2e/frame-deny" };

const LINK_TTL_MS = 6 * 60 * 60 * 1000;
const TRANSIENT_TTL_MS = 10 * 60 * 1000;

/** Test hook: forget the in-memory L1. */
export function clearLinkCache() { cache.clear(); inFlight.clear(); }

export async function inspectLink(id: number, source: string, fetcher: typeof fetch = fetch, store?: PersistentCache): Promise<LinkResult> {
  const hit = cache.get(id);
  if (hit && hit.expires > Date.now()) return hit.value;
  const pending = inFlight.get(id);
  if (pending) return pending;
  const run = (async () => {
    const devPage = import.meta.env?.DEV === true ? devPages[id] : undefined;
    const fixture = devPage ? devFixtureURL(source, devPage) : undefined;
    const fixtureOrigin = fixture ? new URL(fixture).origin : undefined;
    const remember = (value: LinkResult, ttl: number) => {
      if (cache.size >= 500) cache.clear();
      cache.set(id, { value, expires: Date.now() + ttl });
      return value;
    };
    const persisted = await store?.get<LinkResult>(id, "link-v2");
    if (persisted?.preview) return remember(persisted, LINK_TTL_MS);
    let result: LinkResult;
    try {
      const { response, url } = await fetchValidatedResponse(fixture || source, {
        fetcher,
        timeoutMs: 5000,
        validate: fixture ? devFixtureValidator(fixture) : safeReaderURL,
      });
      // An upstream outage is not the page: keep it out of D1 and the edge.
      if (response.status >= 500 || response.status === 429) {
        await response.body?.cancel().catch(() => {});
        throw new Error("Upstream unavailable.");
      }
      const html = response.ok && /^(text\/html|application\/xhtml\+xml)(?:;|$)/i.test(response.headers.get("content-type") || "")
        ? await readBody(response)
        : (await response.body?.cancel().catch(() => {}), "");
      // Cards and the Article view always show the story's public URL.
      result = readLink(html, fixture ? source : url.href, href => publicImage(href) || (!!fixtureOrigin && new URL(href).origin === fixtureOrigin), url.href);
    } catch {
      // Extraction failure: a compact, domain-only card and the browser.
      result = { preview: { kind: "link", url: source, site: site(source) }, transient: true };
      return remember(result, TRANSIENT_TTL_MS);
    }
    await store?.put(id, "link-v2", result, LINK_TTL_MS);
    return remember(result, LINK_TTL_MS);
  })().finally(() => inFlight.delete(id));
  inFlight.set(id, run);
  return run;
}

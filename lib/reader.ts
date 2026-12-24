import { plain } from "./hn.ts";
import { parseFragment } from "parse5";

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;

function blockedIPv4(address: string) {
  const [a, b] = address.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 0 || b === 168)) ||
    (a === 198 && (b === 18 || b === 19 || b === 51)) ||
    (a === 192 && b === 88) || (a === 203 && b === 0);
}

function privateHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (/^(localhost|.+\.localhost|.+\.(local|internal|home|lan|test|invalid))$/.test(host)) return true;
  // WHATWG URL canonicalizes decimal, octal, hexadecimal, and shortened IPv4 forms.
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host)) return blockedIPv4(host);
  if (!host.includes(":")) return false;
  const secondWord = host.startsWith("2001:") ? Number.parseInt(host.split(":")[1] || "0", 16) : Infinity;
  if (host === "::" || host === "::1" || /^f[cd]/.test(host) || /^fe[89ab]/.test(host) ||
      /^ff/.test(host) || secondWord <= 0x1ff || host.startsWith("2001:db8:") ||
      host.startsWith("2002:") || host.startsWith("3fff:") || host.startsWith("100:") ||
      host.startsWith("64:ff9b:")) return true;
  if (host.startsWith("::ffff:")) return true;
  return false;
}

export function safeReaderURL(input: string) {
  try {
    const url = new URL(input);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || (url.port && !["80", "443"].includes(url.port)) || privateHost(url.hostname)) return undefined;
    return url;
  } catch { return undefined; }
}

function safeRelativeReaderURL(target: string, base: string) {
  try { return safeReaderURL(new URL(target, base).href); } catch { return undefined; }
}

export function sanitizeArticle(html: string, base: string) {
  const allowed = new Set(["p", "h1", "h2", "h3", "h4", "blockquote", "ul", "ol", "li", "em", "strong", "b", "i", "a", "img", "figure", "figcaption", "pre", "code", "br", "hr"]);
  const dropped = new Set(["script", "style", "iframe", "object", "svg", "math", "form", "noscript"]);
  const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const root = parseFragment(html) as any;
  const render = (child: any): string => {
    if (child.nodeName === "#text") return escape(child.value);
    if (dropped.has(child.tagName)) return "";
    if (!child.tagName) return child.childNodes?.map(render).join("") || "";
    const { tagName: name, attrs = [], childNodes = [] } = child;
    const content = childNodes.map(render).join("");
    if (!allowed.has(name)) return content;
    if (name === "a") {
      const target = attrs.find((attr: any) => attr.name === "href")?.value;
      const safe = target && safeRelativeReaderURL(target, base);
      return safe ? `<a href="${safe.href.replace(/&/g, "&amp;").replace(/\"/g, "&quot;")}" rel="noopener noreferrer">${content}</a>` : content;
    }
    if (name === "img") {
      const target = attrs.find((attr: any) => attr.name === "src")?.value;
      const safe = target && safeRelativeReaderURL(target, base);
      if (!safe) return "";
      const alt = attrs.find((attr: any) => attr.name === "alt")?.value || "";
      return `<img src="${safe.href.replace(/&/g, "&amp;").replace(/\"/g, "&quot;")}" alt="${escape(alt).replace(/\"/g, "&quot;")}" loading="lazy" referrerpolicy="no-referrer">`;
    }
    return ["br", "hr"].includes(name) ? `<${name}>` : `<${name}>${content}</${name}>`;
  };
  return root.childNodes.map(render).join("");
}

function normalizeHeadline(value: string) {
  return plain(value.replace(/&nbsp;/gi, " ")).toLowerCase();
}

/**
 * Article view already renders the display title as an h1. Drop only a leading
 * body h1 that repeats that headline; keep distinct or non-leading headings.
 */
export function dropMatchingLeadingH1(content: string, title: string) {
  if (!content || !title) return content;
  const match = content.match(/^\s*<h1>([\s\S]*?)<\/h1>\s*/i);
  if (!match) return content;
  if (normalizeHeadline(match[1]) !== normalizeHeadline(title)) return content;
  return content.slice(match[0].length);
}

export function extract(html: string, base: string) {
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, "").trim() || "";
  const author = html.match(/<meta\b[^>]*(?:name|property)=["'](?:author|article:author)["'][^>]*content=["']([^"']+)/i)?.[1] || "";
  const content = html.match(/<(?:article|main)\b[^>]*>([\s\S]*?)<\/(?:article|main)\s*>/i)?.[1] || html;
  const blocks = [...content.matchAll(/<(?:p|h[1-4]|blockquote|pre|figure)\b[^>]*>[\s\S]*?<\/(?:p|h[1-4]|blockquote|pre|figure)\s*>/gi)].map(m => m[0]);
  // Subheads are short by nature: keep h2-h4 with any real text (X bolds them).
  const useful = blocks.filter(block => {
    const text = block.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    return /^<h[2-4]\b/i.test(block) ? text.length > 2 : text.length > 25;
  });
  if (!useful.length) return { title, author, content: "" };
  return { title, author, content: sanitizeArticle(useful.join("\n"), base) };
}

export function charsetFromContentType(value?: string | null) {
  const match = value?.match(/;\s*charset\s*=\s*(?:"([^";]+)"|'([^';]+)'|([^;\s]+))/i);
  const raw = (match?.[1] || match?.[2] || match?.[3] || "").trim().toLowerCase();
  return raw || "utf-8";
}

export function createTextDecoder(contentType?: string | null) {
  try {
    return new TextDecoder(charsetFromContentType(contentType));
  } catch {
    return new TextDecoder("utf-8");
  }
}

export async function readBody(response: Response) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new Error("Article is too large to read.");
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return createTextDecoder(response.headers?.get("content-type")).decode(bytes);
}

export type ValidateURL = (input: string) => URL | undefined;

/**
 * Shared SSRF-safe fetch: validate the source, follow manual redirects, and
 * re-validate every hop. Callers either read the body (Reader) or cancel it
 * immediately and inspect headers only (frame checks). `validate` defaults to
 * the Reader guard, so restricted callers cannot accidentally widen it.
 */
export async function fetchValidatedResponse(
  input: string,
  options: {
    fetcher?: typeof fetch;
    timeoutMs?: number;
    validate?: ValidateURL;
  } = {},
) {
  const fetcher = options.fetcher || fetch;
  const validate = options.validate || safeReaderURL;
  const timeoutMs = options.timeoutMs || 8000;
  let url = validate(input);
  if (!url) throw new Error("This source cannot be opened in Reader.");
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response: Response = await fetcher(url, { redirect: "manual", signal: AbortSignal.timeout(timeoutMs), headers: { Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "Accept-Language": "en-US,en;q=0.9", "Upgrade-Insecure-Requests": "1", "User-Agent": "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36" } });
    if (response.status >= 300 && response.status < 400) {
      if (hop === MAX_REDIRECTS) throw new Error("Too many redirects.");
      const location: string | null = response.headers.get("location");
      url = location ? validate(new URL(location, url).href) : undefined;
      await response.body?.cancel().catch(() => {});
      if (!url) throw new Error("This source redirected to a blocked address.");
      continue;
    }
    return { response, url };
  }
  throw new Error("Too many redirects.");
}

export async function fetchArticle(input: string, fetcher: typeof fetch = fetch) {
  const { response, url } = await fetchValidatedResponse(input, { fetcher });
  if (!response.ok) throw new Error("The source could not be loaded.");
  if (!/^(text\/html|application\/xhtml\+xml)(?:;|$)/i.test(response.headers.get("content-type") || "")) throw new Error("This source is not an HTML article.");
  const article = extract(await readBody(response), url.href);
  const content = dropMatchingLeadingH1(article.content, article.title);
  if (!content) throw new Error("No readable article content was found.");
  return { ...article, content, url: url.href };
}

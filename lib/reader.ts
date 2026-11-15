const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;

function privateHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host === "::" || host === "0:0:0:0:0:0:0:0" || host === "::1" || host === "0:0:0:0:0:0:0:1" || /^fe[89ab]/.test(host) || /^(fc|fd)/.test(host)) return true;
  if (host.startsWith("::ffff:")) {
    const mapped = host.slice(7);
    if (mapped.includes(".")) return privateHost(mapped);
    const words = mapped.split(":");
    if (words.length === 2 && words.every(word => /^[\da-f]{1,4}$/.test(word))) {
      const address = Number.parseInt(words[0], 16) * 65536 + Number.parseInt(words[1], 16);
      return privateHost(`${address >>> 24}.${(address >>> 16) & 255}.${(address >>> 8) & 255}.${address & 255}`);
    }
  }
  const parts = host.split(".").map(Number);
  if (parts.length === 4 && parts.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) {
    const [a, b] = parts;
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  return false;
}

export function safeReaderURL(input: string) {
  try {
    const url = new URL(input);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || privateHost(url.hostname)) return undefined;
    return url;
  } catch { return undefined; }
}

function escapeAttribute(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function safeRelativeReaderURL(target: string, base: string) {
  try { return safeReaderURL(new URL(target, base).href); } catch { return undefined; }
}

export function sanitizeArticle(html: string, base: string) {
  const allowed = new Set(["p", "h1", "h2", "h3", "h4", "blockquote", "ul", "ol", "li", "em", "strong", "b", "i", "a", "img", "figure", "figcaption", "pre", "code", "br", "hr"]);
  return html
    .replace(/<!--[\s\S]*?-->|<(script|style|iframe|object|svg|form|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|style|iframe|object|svg|form|noscript)\b[^>]*\/?>/gi, "")
    .replace(/<\/?([a-z][\w:-]*)\b([^>]*)>/gi, (tag, rawName: string, rawAttrs: string) => {
      const name = rawName.toLowerCase();
      if (!allowed.has(name)) return "";
      if (tag.startsWith("</")) return `</${name}>`;
      if (name === "a") {
        const href = rawAttrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const target = href?.[1] ?? href?.[2] ?? href?.[3];
        const safe = target && safeRelativeReaderURL(target, base);
        return safe ? `<a href="${escapeAttribute(safe.href)}" rel="noopener noreferrer">` : "";
      }
      if (name === "img") {
        const src = rawAttrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const alt = rawAttrs.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const target = src?.[1] ?? src?.[2] ?? src?.[3];
        const safe = target && safeRelativeReaderURL(target, base);
        return safe ? `<img src="${escapeAttribute(safe.href)}" alt="${escapeAttribute(alt?.[1] ?? alt?.[2] ?? alt?.[3] ?? "")}" loading="lazy" referrerpolicy="no-referrer">` : "";
      }
      return `<${name}>`;
    });
}

function extract(html: string, base: string) {
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, "").trim() || "";
  const author = html.match(/<meta\b[^>]*(?:name|property)=["'](?:author|article:author)["'][^>]*content=["']([^"']+)/i)?.[1] || "";
  const content = html.match(/<(?:article|main)\b[^>]*>([\s\S]*?)<\/(?:article|main)\s*>/i)?.[1] || html;
  const blocks = [...content.matchAll(/<(?:p|h[1-4]|blockquote|pre|figure)\b[^>]*>[\s\S]*?<\/(?:p|h[1-4]|blockquote|pre|figure)\s*>/gi)].map(m => m[0]);
  const useful = blocks.filter(block => block.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().length > 25);
  if (!useful.length) return { title, author, content: "" };
  const readable = useful.join("\n");
  return { title, author, content: sanitizeArticle(readable, base) };
}

async function readBody(response: Response) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel(); throw new Error("Article is too large to read."); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

export async function fetchArticle(input: string, fetcher: typeof fetch = fetch) {
  let url = safeReaderURL(input);
  if (!url) throw new Error("This source cannot be opened in Reader.");
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response: Response = await fetcher(url, { redirect: "manual", signal: AbortSignal.timeout(8000), headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": "Hacx/1.0 (reader)" } });
    if (response.status >= 300 && response.status < 400) {
      if (hop === MAX_REDIRECTS) throw new Error("Too many redirects.");
      const location: string | null = response.headers.get("location");
      url = location ? safeReaderURL(new URL(location, url).href) : undefined;
      if (!url) throw new Error("This source redirected to a blocked address.");
      continue;
    }
    if (!response.ok) throw new Error("The source could not be loaded.");
    if (!/^(text\/html|application\/xhtml\+xml)(?:;|$)/i.test(response.headers.get("content-type") || "")) throw new Error("This source is not an HTML article.");
    const article = extract(await readBody(response), url.href);
    if (!article.content) throw new Error("No readable article content was found.");
    return { ...article, url: url.href };
  }
  throw new Error("Too many redirects.");
}

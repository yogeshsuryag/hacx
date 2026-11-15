import { getItem, safeUrl, plain } from "@/lib/hn";
import { attributes } from "@/lib/hn-forms";
import { enforceRateLimit } from "@/lib/rate-limit";
// Restrict server-side source fetching to known public hosts; arbitrary HN URLs
// must never turn this endpoint into a proxy to private network resources.
const hosts = new Set([
  "github.com",
  "github.blog",
  "go.dev",
  "blog.rust-lang.org",
  "rust-lang.org",
  "arxiv.org",
  "spectrum.ieee.org",
  "bbc.com",
  "www.bbc.com",
  "nytimes.com",
  "www.nytimes.com",
  "wired.com",
  "www.wired.com",
  "technologyreview.com",
  "www.technologyreview.com",
  "developer.mozilla.org",
  "openai.com",
  "www.anthropic.com",
  "anthropic.com",
  "blog.cloudflare.com",
  "cloudflare.com",
  "www.cloudflare.com",
  "www.youtube.com",
  "youtube.com",
  "youtu.be",
  "en.wikipedia.org",
  "www.nature.com",
  "nature.com",
  "huggingface.co",
  "ricursive.com",
]);
const cache = new Map<
  number,
  { data: Record<string, string>; expires: number }
>();
async function limitedHTML(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let html = "",
    size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 262144) {
      await reader.cancel();
      break;
    }
    html += decoder.decode(value, { stream: true });
    if (html.includes("</head>")) {
      await reader.cancel();
      break;
    }
  }
  return html;
}
export async function GET(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "read");
    if (limited) return limited;
    const id = Number(new URL(req.url).searchParams.get("id"));
    if (!Number.isSafeInteger(id) || id < 1)
      return Response.json({ error: "Invalid post." }, { status: 400 });
    const hit = cache.get(id);
    if (hit && hit.expires > Date.now())
      return Response.json(hit.data, {
        headers: { "Cache-Control": "public, max-age=21600" },
      });
    const item = await getItem(id);
    let url = safeUrl(item?.url),
      html = "";
    for (let hop = 0; url && hop < 3; hop++) {
      const u = new URL(url);
      if (
        u.protocol !== "https:" ||
        !hosts.has(u.hostname) ||
        u.port ||
        u.username ||
        u.password
      )
        break;
      const r = await fetch(u, {
        redirect: "manual",
        signal: AbortSignal.timeout(6000),
        headers: {
          "User-Agent": "Hacx/1.0 (public link previews)",
          Accept: "text/html",
        },
      });
      if (r.status >= 300 && r.status < 400) {
        const next = r.headers.get("location");
        url = next ? safeUrl(new URL(next, u).href) : undefined;
        continue;
      }
      if (r.ok && r.headers.get("content-type")?.includes("text/html"))
        html = await limitedHTML(r);
      break;
    }
    const meta: Record<string, string> = {};
    for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
      const a = attributes(tag),
        key = a.property || a.name;
      if (key && a.content) meta[key] = a.content;
    }
    const data: Record<string, string> = {};
    const image = meta["og:image"] || meta["twitter:image"];
    if (image && url) {
      const resolved = safeUrl(new URL(image, url).href);
      if (resolved?.startsWith("https://")) data.image = resolved;
    }
    if (meta["og:description"] || meta.description)
      data.description = plain(
        meta["og:description"] || meta.description,
      ).slice(0, 250);
    if (cache.size > 500) cache.clear();
    cache.set(id, { data, expires: Date.now() + 21600000 });
    return Response.json(data, {
      headers: { "Cache-Control": "public, max-age=21600" },
    });
  } catch {
    return Response.json(
      {},
      { headers: { "Cache-Control": "public, max-age=300" } },
    );
  }
}

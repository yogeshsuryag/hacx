import { enforceRateLimit } from "@/lib/rate-limit";
import {
  fetchProxiedPage,
  isChallengePage,
  isHtmlContentType,
  isImageContentType,
  proxyFallbackHtml,
  proxyImageHtml,
  proxyURL,
  readBody,
  rewriteProxiedHtml,
  stripFrameHeaders,
} from "@/lib/proxy";

function htmlFallbackResponse(reason: string, status: number) {
  return new Response(proxyFallbackHtml(reason), {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60" },
  });
}

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, "read");
  if (limited) return limited;
  const raw = new URL(request.url).searchParams.get("url") || "";
  const dev = import.meta.env?.DEV === true;
  const source = proxyURL(raw, dev);
  if (!source) return htmlFallbackResponse("blocked", 400);
  try {
    const { response, url } = await fetchProxiedPage(source.href, { dev });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return htmlFallbackResponse(isChallengePage(response) ? "challenge" : "unavailable", 502);
    }
    const contentType = response.headers.get("content-type");
    if (isImageContentType(contentType)) {
      await response.body?.cancel().catch(() => {});
      const headers = stripFrameHeaders(response.headers);
      headers.set("content-type", "text/html; charset=utf-8");
      headers.set("cache-control", "private, max-age=60");
      return new Response(proxyImageHtml(url.href), { status: 200, headers });
    }
    if (!isHtmlContentType(contentType)) {
      await response.body?.cancel().catch(() => {});
      return htmlFallbackResponse("non-html", 415);
    }
    const rawHtml = await readBody(response);
    if (isChallengePage(response, rawHtml)) {
      return htmlFallbackResponse("challenge", 502);
    }
    const html = rewriteProxiedHtml(rawHtml, url.href);
    const headers = stripFrameHeaders(response.headers);
    headers.set("content-type", "text/html; charset=utf-8");
    headers.set("cache-control", "private, max-age=60");
    return new Response(html, { status: 200, headers });
  } catch {
    return htmlFallbackResponse("unavailable", 502);
  }
}

import { enforceRateLimit } from "@/lib/rate-limit";
import { fetchProxiedPage, isHtmlContentType, proxyURL, readBody, rewriteProxiedHtml, stripFrameHeaders } from "@/lib/proxy";

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, "read");
  if (limited) return limited;
  const raw = new URL(request.url).searchParams.get("url") || "";
  const dev = import.meta.env?.DEV === true;
  const source = proxyURL(raw, dev);
  if (!source) return Response.json({ error: "This address cannot be opened." }, { status: 400 });
  try {
    const { response, url } = await fetchProxiedPage(source.href, { dev });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return Response.json({ error: "This page could not be loaded." }, { status: 502, headers: { "Cache-Control": "public, max-age=60" } });
    }
    if (!isHtmlContentType(response.headers.get("content-type"))) {
      await response.body?.cancel().catch(() => {});
      return Response.json({ error: "This page is not HTML." }, { status: 415, headers: { "Cache-Control": "public, max-age=60" } });
    }
    const html = rewriteProxiedHtml(await readBody(response), url.href);
    const headers = stripFrameHeaders(response.headers);
    headers.set("content-type", "text/html; charset=utf-8");
    headers.set("cache-control", "private, max-age=60");
    return new Response(html, { status: 200, headers });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "This page could not be loaded." }, { status: 502, headers: { "Cache-Control": "public, max-age=60" } });
  }
}

import { getItem, safeUrl } from "@/lib/hn";
import { inspectLink } from "@/lib/link-preview";
import { enforceRateLimit } from "@/lib/rate-limit";

// The Article view's content: the same cached extraction as the card, with the
// body already passed through the reader allowlist sanitizer (lib/reader.ts).
export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, "read");
  if (limited) return limited;
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!Number.isSafeInteger(id) || id < 1) return Response.json({ error: "Invalid post." }, { status: 400 });
  try {
    const item = await getItem(id);
    const url = safeUrl(item?.url);
    if (!url) throw new Error("This post has no article link.");
    const { article } = await inspectLink(id, url);
    if (!article) throw new Error("No readable article content was found.");
    return Response.json(article, { headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "The article could not be loaded." }, { status: 502, headers: { "Cache-Control": "public, max-age=60" } });
  }
}

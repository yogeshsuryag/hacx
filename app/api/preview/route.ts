import { getItem, safeUrl } from "@/lib/hn";
import { inspectLink } from "@/lib/link-preview";
import { enforceRateLimit } from "@/lib/rate-limit";

// Round 19: card metadata for a story (kind, title, excerpt, cover, site).
// Keyed by post id only; the URL always comes from HN, never the client. The
// fetch goes through the shared SSRF guard in lib/reader.ts (see lib/link-preview.ts).
export async function GET(req: Request) {
  const limited = await enforceRateLimit(req, "read");
  if (limited) return limited;
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isSafeInteger(id) || id < 1) return Response.json({ error: "Invalid post." }, { status: 400 });
  try {
    const item = await getItem(id);
    const url = safeUrl(item?.url);
    if (!url) return Response.json({}, { headers: { "Cache-Control": "public, max-age=3600" } });
    const { preview } = await inspectLink(id, url);
    return Response.json(preview, { headers: { "Cache-Control": "public, max-age=21600" } });
  } catch {
    return Response.json({}, { headers: { "Cache-Control": "public, max-age=300" } });
  }
}

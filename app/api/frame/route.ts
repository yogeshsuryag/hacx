import { getItem } from "@/lib/hn";
import { createFrameCache, devFixtureURL, devFixtureValidator, inspectFrame } from "@/lib/frame";
import { enforceRateLimit } from "@/lib/rate-limit";

const cache = createFrameCache();

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, "read");
  if (limited) return limited;
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!Number.isSafeInteger(id) || id < 1) return Response.json({ error: "Invalid post." }, { status: 400 });
  const hit = cache.get(id);
  if (hit) return Response.json(hit, { headers: { "Cache-Control": "public, max-age=3600" } });
  try {
    const item = await getItem(id);
    if (!item?.url) throw new Error("This post has no article link.");
    // The dev-only fixture serves loopback stand-ins; production keeps the
    // public URL and the full SSRF guard. Never accept a URL from the client.
    const fixture = devFixtureURL(item.url);
    const fixtureOrigin = fixture ? new URL(fixture).origin : undefined;
    const result = await inspectFrame(fixture || item.url, {
      validate: fixture ? devFixtureValidator(fixture) : undefined,
      secure: (final) => final.protocol === "https:" || (!!fixtureOrigin && final.origin === fixtureOrigin),
    });
    cache.set(id, result);
    return Response.json(result, { headers: { "Cache-Control": "public, max-age=3600" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "The article could not be checked." }, { status: 502, headers: { "Cache-Control": "public, max-age=60" } });
  }
}

import { env } from "cloudflare:workers";

const digest = async (value: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

/** Optional Cloudflare Rate Limiting binding; local and unconfigured environments are unchanged. */
export async function enforceRateLimit(req: Request, scope: "read" | "account") {
  const limiter = env.HACX_RATE_LIMIT;
  if (!limiter) return null;

  const ip = req.headers.get("cf-connecting-ip") || "unknown";
  const keys = [`${scope}:ip:${ip}`];
  const token = req.headers.get("cookie")?.match(/(?:^|;\s*)hacx_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (token) keys.push(`${scope}:session:${await digest(token)}`);

  for (const key of keys) {
    const result = await limiter.limit({ key });
    if (!result.success)
      return Response.json(
        { error: "Too many requests. Please try again shortly." },
        { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "60" } },
      );
  }
  return null;
}

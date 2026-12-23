import { devFixtureBase } from "./hn.ts";
import { isChallengePage, isHtmlContentType, isImageContentType } from "./proxy.ts";
import { fetchValidatedResponse, safeReaderURL, type ValidateURL } from "./reader.ts";

export type FrameKind = "html" | "image" | "other";
export type FrameResult = { url: string; finalUrl: string; frameable: boolean; reason?: string; kind?: FrameKind };
export type FrameDecision = { frameable: boolean; reason?: string };

/**
 * Pure header decision. A page is only frameable when it opts out of both
 * framing controls and the final URL is secure. Anything else fails closed.
 * `secure` is passed in by the caller because the dev fixture serves loopback
 * HTTP pages that are not mixed content under the dev app's HTTP origin.
 */
export function frameDecision(headers: Headers, secure = true): FrameDecision {
  // Any X-Frame-Options value is treated as an explicit opt-out.
  if (headers.has("x-frame-options")) return { frameable: false, reason: "x-frame-options" };
  // Headers combines repeated CSP fields with ", "; split on commas and
  // semicolons so every frame-ancestors directive is inspected. Only an
  // explicit "*" grants framing.
  const directives = (headers.get("content-security-policy") || "")
    .split(/[;,]/)
    .map(part => part.trim().toLowerCase())
    .filter(part => part.startsWith("frame-ancestors"));
  if (directives.length) {
    const allowsAny = directives.some(directive =>
      directive.slice("frame-ancestors".length).trim().split(/\s+/).includes("*"),
    );
    if (!allowsAny) return { frameable: false, reason: "frame-ancestors" };
  }
  if (!secure) return { frameable: false, reason: "mixed-content" };
  return { frameable: true };
}

/** Bounded, time-limited per-post cache shared by the frame endpoint. */
export function createFrameCache(limit = 500, ttlMs = 6 * 60 * 60 * 1000) {
  const entries = new Map<number, { result: FrameResult; expires: number }>();
  return {
    get(id: number) {
      const hit = entries.get(id);
      return hit && hit.expires > Date.now() ? hit.result : undefined;
    },
    set(id: number, result: FrameResult) {
      if (entries.size >= limit) entries.clear();
      entries.set(id, { result, expires: Date.now() + ttlMs });
    },
    get size() { return entries.size; },
    clear() { entries.clear(); },
  };
}

/**
 * Dev-only: point fixture story URLs at the e2e fixture's article pages. The
 * fixture binding is configured only by the dev Worker, and only loopback
 * hosts are accepted. Production always returns undefined here.
 */
export function devFixtureURL(source: string, pathname: string, base = devFixtureBase()): string | undefined {
  if (!base) return undefined;
  let from: URL, to: URL;
  try { from = new URL(source); to = new URL(base); } catch { return undefined; }
  if (from.hostname !== "example.test") return undefined;
  if (!["127.0.0.1", "localhost", "[::1]"].includes(to.hostname)) return undefined;
  to.pathname = pathname;
  to.search = "";
  return to.href;
}

/** Restricts the initial fetch and every redirect hop to the fixture origin. */
export function devFixtureValidator(fixtureURL: string): ValidateURL {
  const origin = new URL(fixtureURL).origin;
  return (input: string) => {
    const safe = safeReaderURL(input);
    if (safe) return safe;
    try {
      const candidate = new URL(input);
      return candidate.origin === origin ? candidate : undefined;
    } catch { return undefined; }
  };
}

/**
 * Header-only frame probe. Uses the shared SSRF-safe fetcher (manual redirects,
 * re-validated per hop, bounded timeout) then cancels the body immediately.
 */
export async function inspectFrame(
  url: string,
  options: {
    fetcher?: typeof fetch;
    validate?: ValidateURL;
    secure?: (final: URL) => boolean;
  } = {},
): Promise<FrameResult> {
  const secure = options.secure || ((final: URL) => final.protocol === "https:");
  const { response, url: final } = await fetchValidatedResponse(url, {
    fetcher: options.fetcher,
    timeoutMs: 5000,
    validate: options.validate || safeReaderURL,
  });
  await response.body?.cancel().catch(() => {});
  const contentType = response.headers.get("content-type");
  let kind: FrameKind | undefined;
  let decision: FrameDecision;
  if (isChallengePage(response)) {
    decision = { frameable: false, reason: "challenge" };
  } else if (!response.ok) {
    decision = { frameable: false, reason: "unavailable" };
  } else if (isImageContentType(contentType)) {
    kind = "image";
    decision = { frameable: false, reason: secure(final) ? "image" : "mixed-content" };
  } else if (contentType && !isHtmlContentType(contentType)) {
    kind = "other";
    decision = { frameable: false, reason: "non-html" };
  } else {
    decision = frameDecision(response.headers, secure(final));
  }
  return {
    url,
    finalUrl: final.href,
    frameable: decision.frameable,
    ...(decision.reason ? { reason: decision.reason } : {}),
    ...(kind ? { kind } : {}),
  };
}

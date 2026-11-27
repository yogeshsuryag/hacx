import { devFixtureBase } from "./hn.ts";
import { fetchValidatedResponse, readBody, safeReaderURL, type ValidateURL } from "./reader.ts";

const STRIP_HEADERS = [
  "x-frame-options",
  "content-security-policy",
  "content-security-policy-report-only",
  "cross-origin-opener-policy",
  "cross-origin-embedder-policy",
];

function escapeAttr(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/**
 * Dev-only: the e2e fixture is loopback HTTP, which safeReaderURL rejects.
 * Production never has a fixture base, so this returns undefined there.
 */
export function proxyURL(input: string, dev = false, fixtureBase = devFixtureBase()): URL | undefined {
  const safe = safeReaderURL(input);
  if (safe) return safe;
  if (!dev) return undefined;
  const base = fixtureBase;
  if (!base) return undefined;
  try {
    const candidate = new URL(input);
    const origin = new URL(base).origin;
    if (candidate.origin !== origin) return undefined;
    if (!["127.0.0.1", "localhost", "[::1]"].includes(candidate.hostname)) return undefined;
    return candidate;
  } catch { return undefined; }
}

export function rewriteProxiedHtml(html: string, base: string): string {
  const cleaned = html.replace(/<meta\b[^>]*http-equiv\s*=\s*(["']?)content-security-policy\1[^>]*>/gi, "");
  const tag = `<base href="${escapeAttr(base)}">`;
  if (/<head\b[^>]*>/i.test(cleaned)) return cleaned.replace(/<head\b[^>]*>/i, match => `${match}${tag}`);
  if (/<html\b[^>]*>/i.test(cleaned)) return cleaned.replace(/<html\b[^>]*>/i, match => `${match}<head>${tag}</head>`);
  return `<head>${tag}</head>${cleaned}`;
}

export function stripFrameHeaders(headers: Headers) {
  const copy = new Headers(headers);
  for (const name of STRIP_HEADERS) copy.delete(name);
  return copy;
}

export function isHtmlContentType(value: string | null) {
  if (!value) return false;
  const type = value.toLowerCase().split(";")[0].trim();
  return type === "text/html" || type === "application/xhtml+xml";
}

export async function fetchProxiedPage(
  input: string,
  options: { fetcher?: typeof fetch; validate?: ValidateURL; dev?: boolean } = {},
) {
  const validate = options.validate || ((url: string) => proxyURL(url, options.dev));
  const { response, url } = await fetchValidatedResponse(input, {
    fetcher: options.fetcher,
    timeoutMs: 8000,
    validate,
  });
  return { response, url };
}

export { readBody };

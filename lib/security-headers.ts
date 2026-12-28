/**
 * t150u: one set of security headers on every page and API response.
 * script-src keeps 'unsafe-inline' because vinext streams inline RSC/hydration
 * scripts without a nonce hook; everything else is locked to 'self', with
 * https: only where the product needs the open web: link-card and article
 * images, and the in-app browser iframe. Hacx itself can never be framed.
 */
export function contentSecurityPolicy(dev = false) {
  const http = dev ? " http:" : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https:${http}`,
    "font-src 'self' data:",
    `connect-src 'self' https://cloudflareinsights.com${dev ? " ws: wss:" : ""}`,
    `frame-src 'self' https:${http}`,
    "media-src 'self' data: blob:",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export const PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), magnetometer=(), gyroscope=(), accelerometer=(), display-capture=(), browsing-topics=()";

export function securityHeaders(dev = false): Record<string, string> {
  return {
    "Content-Security-Policy": contentSecurityPolicy(dev),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": PERMISSIONS_POLICY,
    "X-Frame-Options": "DENY",
    "Cross-Origin-Opener-Policy": "same-origin",
    ...(dev ? {} : { "Strict-Transport-Security": "max-age=31536000; includeSubDomains" }),
  };
}

/**
 * Proxied documents must be frameable by Hacx itself, and must not inherit
 * the app's lock-down CSP (that would block the site's own scripts, images,
 * and fonts). Only framing and nosniff are forced here.
 */
export function proxySecurityHeaders(): Record<string, string> {
  return {
    "Content-Security-Policy": "frame-ancestors 'self'",
    "X-Frame-Options": "SAMEORIGIN",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": PERMISSIONS_POLICY,
    "X-Robots-Tag": "noindex, nofollow",
  };
}

function applyHeaders(response: Response, headers: Record<string, string>): Response {
  try {
    for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    for (const [name, value] of Object.entries(headers)) copy.headers.set(name, value);
    return copy;
  }
}

/** Hashed build assets can be cached forever. HTML and the service worker stay uncached. */
export const IMMUTABLE_ASSET = "public, max-age=31536000, immutable";

export function isFingerprintedAsset(pathname: string) {
  return pathname.startsWith("/_next/static/");
}

function appendVary(headers: Headers, token: string) {
  const existing = headers.get("Vary");
  if (!existing) {
    headers.set("Vary", token);
    return;
  }
  const values = existing.split(",").map((part) => part.trim().toLowerCase());
  if (!values.includes(token.toLowerCase())) {
    headers.set("Vary", `${existing}, ${token}`);
  }
}

/** Add the headers, copying the response first if its headers are immutable. */
export function withSecurityHeaders(response: Response, dev = false, request?: Request): Response {
  const pathname = request ? new URL(request.url).pathname : "";
  const proxy = pathname === "/api/proxy";
  const headers = proxy ? proxySecurityHeaders() : { ...securityHeaders(dev) };
  if (!proxy && isFingerprintedAsset(pathname)) headers["Cache-Control"] = IMMUTABLE_ASSET;
  const secured = applyHeaders(response, headers);
  if (pathname === "/") {
    try {
      appendVary(secured.headers, "Cookie");
    } catch {
      const copy = new Response(secured.body, secured);
      appendVary(copy.headers, "Cookie");
      return copy;
    }
  }
  return secured;
}

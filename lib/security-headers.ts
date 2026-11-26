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
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https:${http}`,
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    `frame-src https:${http}`,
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

/** Add the headers, copying the response first if its headers are immutable. */
export function withSecurityHeaders(response: Response, dev = false): Response {
  const headers = securityHeaders(dev);
  try {
    for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    for (const [name, value] of Object.entries(headers)) copy.headers.set(name, value);
    return copy;
  }
}

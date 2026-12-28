/** Exact same-origin CSRF check for cookie-authenticated mutations. */
export function requireSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin || origin !== new URL(req.url).origin)
    throw new Error("Please refresh Hacx and try again.");
}

/** Default CSRF + JSON content-type guard for state-changing API routes. */
export function requireOrigin(req: Request) {
  requireSameOrigin(req);
  if (!req.headers.get("content-type")?.includes("application/json"))
    throw new Error("Expected JSON.");
}

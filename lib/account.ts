import { env } from "cloudflare:workers";
import { e2eAuthEnabled } from "./e2e-auth";
import { seal, unsealWithRotation } from "./session-crypto";
export { cookie } from "./session-cookie";
export const encryptCookie = (value: string) =>
  seal(value, env.HN_SESSION_KEY || "");
export function database() {
  if (!env.DB)
    throw new Error(
      "Account storage is unavailable. Please try again shortly.",
    );
  return env.DB;
}
export async function hash(value: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
export type Session = {
  token_hash: string;
  username: string;
  hn_cookie: string;
  expires: number;
};
export async function sessionTokenHash(req: Request) {
  const token = req.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)hacx_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  return token ? hash(token) : null;
}
export function e2eSession(req: Request) {
  const enabled = e2eAuthEnabled(env.HACX_E2E_AUTH, import.meta.env?.DEV === true);
  if (!enabled || !/(?:^|;\s*)hacx_e2e_session=fixture(?:;|$)/.test(req.headers.get("cookie") || "")) return null;
  return { token_hash: "e2e-fixture", username: "fixture", hn_cookie: "user=fixture", expires: Number.MAX_SAFE_INTEGER };
}
export async function session(req: Request) {
  const fake = e2eSession(req);
  if (fake) return fake;
  const tokenHash = await sessionTokenHash(req);
  if (!tokenHash) return null;
  const row = await database()
    .prepare("SELECT * FROM sessions WHERE token_hash = ? AND expires > ?")
    .bind(tokenHash, Date.now())
    .first<Session>();
  if (!row) return null;
  try {
    const opened = await unsealWithRotation(row.hn_cookie, {
      current: env.HN_SESSION_KEY || "",
      previous: env.HN_SESSION_KEY_PREVIOUS,
    });
    if (opened.needsReseal) {
      const resealed = await seal(opened.value, env.HN_SESSION_KEY || "");
      await database()
        .prepare("UPDATE sessions SET hn_cookie = ? WHERE token_hash = ? AND hn_cookie = ?")
        .bind(resealed, row.token_hash, row.hn_cookie)
        .run();
    }
    return { ...row, hn_cookie: opened.value };
  } catch {
    return null;
  }
}
export function requireOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin || origin !== new URL(req.url).origin)
    throw new Error("Please refresh Hacx and try again.");
  if (!req.headers.get("content-type")?.includes("application/json"))
    throw new Error("Expected JSON.");
}
export async function discardUnreadBody(req: Request) {
  if (!req.body || req.bodyUsed) return;
  const reader = req.body.getReader();
  try {
    while (!(await reader.read()).done) {
      /* Discard without buffering. */
    }
  } catch {
    /* A disconnected client has no remaining request to drain. */
  } finally {
    reader.releaseLock();
  }
}
export async function readBody(
  req: Request,
  limit: number,
): Promise<Record<string, any>> {
  const reader = req.body?.getReader();
  if (!reader) throw new Error("Empty request.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  let oversized = false;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      oversized = true;
      chunks.length = 0;
    }
    // Consume rejected bodies without retaining them; the Worker bridge reuses the connection.
    if (!oversized) chunks.push(value);
  }
  if (oversized) throw new Error("This request is too large.");
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("Invalid JSON request.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Error("Invalid request.");
  return data;
}
export async function hnFetch(
  path: string,
  hnCookie?: string,
  body?: URLSearchParams,
) {
  const url = new URL(path, "https://news.ycombinator.com/");
  if (url.origin !== "https://news.ycombinator.com")
    throw new Error("Invalid HN destination.");
  return fetch(url, {
    method: body ? "POST" : "GET",
    headers: {
      ...(hnCookie ? { cookie: hnCookie } : {}),
      ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      "User-Agent": "Hacx/1.0 (user-directed Hacker News client)",
    },
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
  });
}
export function apiError(e: unknown, status = 400) {
  return Response.json(
    { error: e instanceof Error ? e.message : "Please try again." },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

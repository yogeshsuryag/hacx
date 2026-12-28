import { apiError, database, session } from "@/lib/account";
import { requireSameOrigin } from "@/lib/request-origin";
import { enforceRateLimit } from "@/lib/rate-limit";
import {
  MEDIA_MAX_BYTES,
  isMediaKind,
  readMediaBytes,
  validateMedia,
  validateMediaHeader,
} from "@/lib/profile-media";

const NAME = /^[\w-]{1,32}$/;

/** Public, immutable per version: ?user=&kind=avatar|banner&v=<updated_at>. */
export async function GET(req: Request) {
  try {
    const p = new URL(req.url).searchParams;
    const user = p.get("user") || "", kind = p.get("kind");
    if (!NAME.test(user) || !isMediaKind(kind)) return new Response("Not found", { status: 404 });
    const row = await database()
      .prepare("SELECT mime, data FROM profile_media WHERE username = ? AND kind = ?")
      .bind(user, kind)
      .first<{ mime: string; data: ArrayBuffer | number[] }>();
    if (!row) return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=60" } });
    const bytes = row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : Uint8Array.from(row.data);
    return new Response(bytes, {
      headers: {
        "Content-Type": "image/webp",
        "Content-Length": String(bytes.length),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
      },
    });
  } catch (e) {
    return apiError(e, 503);
  }
}

/** Signed in: ?kind=avatar|banner with a raw image/webp body, own user only. */
export async function POST(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    try { requireSameOrigin(req); } catch (e) { return apiError(e, 403); }
    const s = await session(req);
    if (!s) return apiError(new Error("Sign in to edit your profile."), 401);
    const url = new URL(req.url);
    const contentType = req.headers.get("content-type");
    validateMediaHeader(url.searchParams.get("kind"), contentType);
    const bytes = await readMediaBytes(req, MEDIA_MAX_BYTES);
    const kind = validateMedia(url.searchParams.get("kind"), contentType, bytes);
    const now = Date.now();
    await database()
      .prepare(
        `INSERT INTO profile_media (username,kind,mime,data,updated_at) VALUES (?,?,?,?,?)
         ON CONFLICT(username,kind) DO UPDATE SET mime=excluded.mime,data=excluded.data,updated_at=excluded.updated_at`,
      )
      .bind(s.username, kind, "image/webp", bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), now)
      .run();
    return Response.json({ v: now }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return apiError(e, 400);
  }
}

/** Signed in: ?kind=avatar|banner removes your own image. */
export async function DELETE(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    try { requireSameOrigin(req); } catch (e) { return apiError(e, 403); }
    const s = await session(req);
    if (!s) return apiError(new Error("Sign in to edit your profile."), 401);
    const kind = new URL(req.url).searchParams.get("kind");
    if (!isMediaKind(kind)) throw new Error("Unknown image type.");
    await database().prepare("DELETE FROM profile_media WHERE username = ? AND kind = ?").bind(s.username, kind).run();
    return Response.json({ v: 0 }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return apiError(e, 400);
  }
}

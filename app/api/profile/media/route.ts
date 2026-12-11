import { apiError, database, session } from "@/lib/account";
import { enforceRateLimit } from "@/lib/rate-limit";
import { MEDIA_MAX_BYTES, isMediaKind, isWebp, mediaBytes, mediaOriginError, validateMedia } from "@/lib/profile-media";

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
    const bytes = mediaBytes(row.data);
    if (!isWebp(bytes)) return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=60" } });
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
    const originError = mediaOriginError(req.headers.get("origin"), new URL(req.url).origin, req.headers.get("content-type"), false);
    if (originError) throw new Error(originError);
    const s = await session(req);
    if (!s) return apiError(new Error("Sign in to edit your profile."), 401);
    if (Number(req.headers.get("content-length") || 0) > MEDIA_MAX_BYTES) throw new Error("Image is too large (150 KB max).");
    const bytes = new Uint8Array(await req.arrayBuffer());
    const kind = validateMedia(new URL(req.url).searchParams.get("kind"), req.headers.get("content-type"), bytes);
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
    const originError = mediaOriginError(req.headers.get("origin"), new URL(req.url).origin, req.headers.get("content-type"), true);
    if (originError) throw new Error(originError);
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

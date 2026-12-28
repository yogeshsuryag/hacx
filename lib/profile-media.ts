/** Profile photo and banner: limits, validation and crop math (pure; shared by API, editor and tests). */
export const MEDIA_KINDS = ["avatar", "banner"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
export const MEDIA_MAX_BYTES = 150 * 1024;
export const MEDIA_SIZE: Record<MediaKind, { w: number; h: number }> = {
  avatar: { w: 400, h: 400 },
  banner: { w: 1500, h: 500 },
};

export const isMediaKind = (value: unknown): value is MediaKind => MEDIA_KINDS.includes(value as MediaKind);

/** "RIFF" <size> "WEBP" */
export function isWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  const tag = (from: number, text: string) => [...text].every((c, i) => bytes[from + i] === c.charCodeAt(0));
  return tag(0, "RIFF") && tag(8, "WEBP");
}

/** Validates upload target kind and exact MIME type before buffering bytes. */
export function validateMediaHeader(kind: unknown, mime: string | null): MediaKind {
  if (!isMediaKind(kind)) throw new Error("Unknown image type.");
  if (mime !== "image/webp") throw new Error("Images must be WebP.");
  return kind;
}

/** Throws a user-facing message when the upload is not an acceptable image. */
export function validateMedia(kind: unknown, mime: string | null, bytes: Uint8Array): MediaKind {
  const validKind = validateMediaHeader(kind, mime);
  if (!bytes.length) throw new Error("Empty image.");
  if (bytes.length > MEDIA_MAX_BYTES) throw new Error("Image is too large (150 KB max).");
  if (!isWebp(bytes)) throw new Error("Images must be WebP.");
  return validKind;
}

/** Reads a raw upload body while enforcing maxBytes even if Content-Length is missing or spoofed. */
export async function readMediaBytes(req: Request, maxBytes = MEDIA_MAX_BYTES): Promise<Uint8Array> {
  if (Number(req.headers.get("content-length") || 0) > maxBytes) {
    throw new Error("Image is too large (150 KB max).");
  }
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error("Image is too large (150 KB max).");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Centre-crop rectangle in source pixels so the source covers a dw:dh frame. */
export function coverCrop(sw: number, sh: number, dw: number, dh: number) {
  const scale = Math.max(dw / sw, dh / sh);
  const cw = Math.min(sw, Math.round(dw / scale)), ch = Math.min(sh, Math.round(dh / scale));
  return { sx: Math.floor((sw - cw) / 2), sy: Math.floor((sh - ch) / 2), sw: cw, sh: ch };
}

export const mediaUrl = (user: string, kind: MediaKind, version: number) =>
  `/api/profile/media?user=${encodeURIComponent(user)}&kind=${kind}&v=${version}`;

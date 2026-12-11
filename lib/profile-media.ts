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

/** Throws a user-facing message when the upload is not an acceptable image. */
export function validateMedia(kind: unknown, mime: string | null, bytes: Uint8Array): MediaKind {
  if (!isMediaKind(kind)) throw new Error("Unknown image type.");
  if (mime !== "image/webp") throw new Error("Images must be WebP.");
  if (!bytes.length) throw new Error("Empty image.");
  if (bytes.length > MEDIA_MAX_BYTES) throw new Error("Image is too large (150 KB max).");
  if (!isWebp(bytes)) throw new Error("Images must be WebP.");
  return kind;
}

/** Centre-crop rectangle in source pixels so the source covers a dw:dh frame. */
export function coverCrop(sw: number, sh: number, dw: number, dh: number) {
  const scale = Math.max(dw / sw, dh / sh);
  const cw = Math.min(sw, Math.round(dw / scale)), ch = Math.min(sh, Math.round(dh / scale));
  return { sx: Math.floor((sw - cw) / 2), sy: Math.floor((sh - ch) / 2), sw: cw, sh: ch };
}

export const mediaUrl = (user: string, kind: MediaKind, version: number) =>
  `/api/profile/media?user=${encodeURIComponent(user)}&kind=${kind}&v=${version}`;

/**
 * Same-origin gate for photo and banner writes. Those requests are raw WebP
 * (or a body-less DELETE), so they cannot share the JSON content-type check.
 */
export function mediaOriginError(origin: string | null, pageOrigin: string, contentType: string | null, deleting: boolean): string | null {
  if (!origin || origin !== pageOrigin) return "Please refresh Hacx and try again.";
  if (!deleting && !contentType?.toLowerCase().includes("image/webp")) return "Images must be WebP.";
  return null;
}

/** Bytes from a D1 blob: ArrayBuffer, a view, a byte list, or base64. Always a fresh ArrayBuffer copy. */
export function mediaBytes(data: unknown): Uint8Array<ArrayBuffer> {
  const copy = (source: ArrayBufferView): Uint8Array<ArrayBuffer> => {
    const out = new Uint8Array(source.byteLength);
    out.set(new Uint8Array(source.buffer, source.byteOffset, source.byteLength));
    return out;
  };
  if (data instanceof ArrayBuffer) return copy(new Uint8Array(data));
  if (ArrayBuffer.isView(data)) return copy(data);
  if (Array.isArray(data) && data.every((n) => typeof n === "number" && n >= 0 && n <= 255)) return Uint8Array.from(data);
  if (typeof data === "string" && data.length > 0) {
    if (/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      try {
        const bin = atob(data);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        if (isWebp(out)) return out;
      } catch { /* Not base64; try the string as raw bytes. */ }
    }
    const raw = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) raw[i] = data.charCodeAt(i) & 255;
    return raw;
  }
  throw new Error("Could not read the image.");
}

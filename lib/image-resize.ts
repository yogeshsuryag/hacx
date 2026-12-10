"use client";
import { MEDIA_MAX_BYTES, MEDIA_SIZE, coverCrop, type MediaKind } from "./profile-media.ts";

/** Centre-crops to the kind's size and encodes WebP, lowering quality (then size) until it fits the cap. */
export async function resizeToWebp(file: Blob, kind: MediaKind): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("That image could not be read."); });
  const { w, h } = MEDIA_SIZE[kind];
  const crop = coverCrop(bitmap.width, bitmap.height, w, h);
  for (const scale of [1, 0.8, 0.64, 0.5]) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.getContext("2d")!.drawImage(bitmap, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.8, 0.7, 0.6, 0.5, 0.4]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
      if (!blob || blob.type !== "image/webp") throw new Error("Your browser can’t save WebP photos.");
      if (blob.size <= MEDIA_MAX_BYTES) { bitmap.close?.(); return blob; }
    }
  }
  bitmap.close?.();
  throw new Error("That image is too detailed to fit 150 KB. Try another.");
}

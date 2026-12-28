import { highlightsStorageKey, type ReaderHighlight } from "./reader-highlights.ts";

type PendingHighlight = {
  ownerKey: string;
  highlight: ReaderHighlight;
};

let pending: PendingHighlight | null = null;

/** Store a highlight in memory for the next matching reader navigation. */
export function setPendingHighlight(highlight: ReaderHighlight, owner?: string | null): void {
  if (!highlight || !Number.isSafeInteger(highlight.storyId) || highlight.storyId < 1 || !highlight.id) {
    pending = null;
    return;
  }
  pending = { ownerKey: highlightsStorageKey(owner), highlight };
}

/** Consume and return the pending highlight when storyId and owner match. */
export function takePendingHighlight(storyId: number, owner?: string | null): ReaderHighlight | undefined {
  if (!pending) return undefined;
  const ownerKey = highlightsStorageKey(owner);
  if (pending.ownerKey !== ownerKey) {
    pending = null;
    return undefined;
  }
  if (!Number.isSafeInteger(storyId) || storyId < 1 || pending.highlight.storyId !== storyId) {
    return undefined;
  }
  const { highlight } = pending;
  pending = null;
  return highlight;
}

import type { Item } from "./hn.ts";

export type ReplyBoundary = { time: number; id: number };
export type ReplyCursor = ReplyBoundary & { through: number };
export type NotificationBatch = {
  candidates: ReplyBoundary[];
  items: Item[];
  through: number;
  nextScan?: string;
  scanned: number;
  total: number;
};
export type NotificationPage = {
  items: Item[];
  through: number;
  next?: ReplyCursor;
};
export type NotificationProgress = NotificationPage & {
  complete: boolean;
  scanned: number;
  total: number;
};

export function newestReply(a: ReplyBoundary, b: ReplyBoundary) {
  return b.time - a.time || b.id - a.id;
}
export function mergeReplyItems(first: Item[], second: Item[]) {
  return [...new Map([...first, ...second].map((item) => [item.id, item])).values()]
    .sort(newestReply);
}
export function mergeReplyCandidates(first: ReplyBoundary[], second: ReplyBoundary[]) {
  return [...new Map([...first, ...second].map((item) => [item.id, item])).values()]
    .sort(newestReply).slice(0, 25);
}

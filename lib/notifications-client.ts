import { read } from "./client.ts";
import {
  mergeReplyCandidates,
  type NotificationBatch, type NotificationPage, type NotificationProgress, type ReplyCursor,
} from "./notification-types.ts";
import type { Item } from "./hn.ts";

type Options = {
  before?: ReplyCursor;
  after?: number;
  fresh?: boolean;
  signal?: AbortSignal;
  onProgress?: (page: NotificationProgress) => void;
};
export async function loadNotificationPage(
  owner: string, options: Options = {},
  transport = (url: string, fresh: boolean) => read<NotificationBatch>(url, fresh),
): Promise<NotificationPage> {
  let candidates: NotificationBatch["candidates"] = [];
  const verified = new Map<number, Item>();
  const visited = new Set<string>();
  let scan: string | undefined, through = options.before?.through;
  let page: NotificationPage = { items: [], through: through || 0 };
  do {
    options.signal?.throwIfAborted();
    const p = new URLSearchParams({ owner });
    if (through !== undefined) p.set("through", String(through));
    if (options.after !== undefined) p.set("after", String(options.after));
    if (options.before) {
      p.set("beforeTime", String(options.before.time));
      p.set("beforeId", String(options.before.id));
    }
    if (scan) p.set("scan", scan);
    if (candidates.length === 25) p.set("cut", String(candidates[24].time));
    const result = await transport(`/api/notifications?${p}`, Boolean(options.fresh && !scan));
    options.signal?.throwIfAborted();
    through = result.through;
    candidates = mergeReplyCandidates(candidates, result.candidates);
    for (const item of result.items) verified.set(item.id, item);
    const retained = new Set(candidates.map((item) => item.id));
    for (const id of verified.keys()) if (!retained.has(id)) verified.delete(id);
    const boundary = candidates[23];
    page = {
      items: candidates.slice(0, 24).flatMap((item) => {
        const value = verified.get(item.id); return value ? [value] : [];
      }),
      through,
      next: !result.nextScan && candidates.length > 24 ? { ...boundary, through } : undefined,
    };
    options.onProgress?.({ ...page, complete: !result.nextScan,
      scanned: result.scanned, total: result.total });
    scan = result.nextScan;
    if (scan && visited.has(scan)) throw new Error("Reply discovery did not advance. Try again.");
    if (scan) visited.add(scan);
  } while (scan);
  return page;
}

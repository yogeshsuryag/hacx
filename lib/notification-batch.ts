import type { Item } from "./hn.ts";
import type { ReplyRange } from "./reply-search.ts";
import { mergeReplyCandidates, type NotificationBatch } from "./notification-types.ts";

type Dependencies = {
  search: (parents: number[], range: ReplyRange, recent: boolean) => Promise<Item[]>;
  verify: (ids: number[]) => Promise<Item[]>;
};
export type NotificationQuery = ReplyRange & { scan?: string; cut?: number };

export async function notificationBatch(
  submitted: number[], owner: string, query: NotificationQuery, deps: Dependencies,
): Promise<NotificationBatch> {
  const ids = [...new Set(submitted.filter((id) => Number.isSafeInteger(id) && id > 0))]
    .sort((a, b) => b - a);
  const owned = new Set(ids);
  let candidates: NotificationBatch["candidates"] = [];
  let nextScan: string | undefined;
  let scanned = 0, total = ids.length;
  const lower = Math.max(query.after || 0, query.cut || 0);
  const ranges: { parents: number[]; range: ReplyRange; recent: boolean }[] = [];
  if (ids.length && query.after !== undefined) {
    const upper = Math.min(query.through, query.before?.time ?? query.through);
    const end = query.scan ? Number(query.scan.slice(1)) : upper;
    if (query.scan && (!/^t\d+$/.test(query.scan) || end > upper))
      throw new Error("Invalid reply scan.");
    total = Math.max(0, upper - lower + 1);
    let next = end;
    for (let count = 0; count < 10 && next >= lower; count++) {
      const start = Math.max(lower, next - 59);
      ranges.push({ parents: ids, recent: true, range: {
        through: next, after: start,
        before: query.before?.time === next ? query.before : undefined,
      } });
      next = start - 1;
    }
    scanned = Math.min(total, Math.max(0, upper - next));
    if (next >= lower) nextScan = `t${next}`;
  } else if (ids.length) {
    const before = query.scan ? Number(query.scan.slice(1)) : Infinity;
    if (query.scan && !/^p\d+$/.test(query.scan)) throw new Error("Invalid reply scan.");
    const remaining = ids.filter((id) => id < before);
    const selected = remaining.slice(0, 1000);
    scanned = ids.length - remaining.length + selected.length;
    if (remaining.length > selected.length) nextScan = `p${selected[selected.length - 1]}`;
    for (let index = 0; index < selected.length; index += 100)
      ranges.push({ parents: selected.slice(index, index + 100), recent: false,
        range: { ...query, after: lower || undefined } });
  }
  for (let index = 0; index < ranges.length; index += 6) {
    const results = await Promise.all(ranges.slice(index, index + 6).map(
      (entry) => deps.search(entry.parents, entry.range, entry.recent),
    ));
    for (const result of results)
      candidates = mergeReplyCandidates(candidates, result.map(({ id, time }) => ({ id, time })));
  }
  const items = candidates.length ? (await deps.verify(candidates.map((item) => item.id)))
    .filter((item) => item.type === "comment" && !item.deleted && !item.dead &&
      item.by !== owner && item.parent !== undefined && owned.has(item.parent)) : [];
  return { candidates, items, through: query.through, nextScan, scanned, total };
}

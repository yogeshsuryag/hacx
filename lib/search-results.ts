import type { Item } from "@/lib/hn";

const PAGE_SIZE = 24;

/** Hydrate Algolia's ordered IDs from canonical HN items, never index fields. */
export async function canonicalSearchResults(
  hits: Record<string, unknown>[],
  loadItems: (ids: number[]) => Promise<Item[]>,
): Promise<Item[]> {
  const ids = hits.slice(0, PAGE_SIZE).map((hit) => {
    const raw = hit.objectID;
    if (typeof raw !== "string" || !/^\d+$/.test(raw)) return null;
    const id = Number(raw);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  });
  const uniqueIds = [...new Set(ids.filter((id): id is number => id !== null))];
  if (!uniqueIds.length) return [];

  const canonical = await loadItems(uniqueIds);
  const byId = new Map(canonical.map((item) => [item.id, item]));
  const seen = new Set<number>();
  const results = ids.flatMap((id) => {
    if (id === null || seen.has(id)) return [];
    seen.add(id);
    const item = byId.get(id);
    return item && !item.dead && !item.deleted ? [item] : [];
  });
  const context = new Map<number, Item>();
  let pending = [...new Set(results
    .filter((item) => item.type === "comment" && item.parent)
    .map((item) => item.parent!)
    .filter((id) => Number.isSafeInteger(id) && id > 0))];
  // Resolve comment ancestry to its discussion story, while capping all
  // contextual hydration at one page of canonical items.
  let contextBudget = PAGE_SIZE;
  while (pending.length && contextBudget > 0) {
    const batch = pending.filter((id) => !context.has(id)).slice(0, contextBudget);
    if (!batch.length) break;
    const parents = await loadItems(batch);
    for (const parent of parents) context.set(parent.id, parent);
    contextBudget -= batch.length;
    pending = [...new Set(parents
      .filter((item) => item.type === "comment" && item.parent)
      .map((item) => item.parent!)
      .filter((id) => Number.isSafeInteger(id) && id > 0 && !context.has(id)))];
  }
  return results.map((item) => {
    if (item.type !== "comment") return item;
    let parentId = item.parent;
    const visited = new Set<number>();
    while (parentId && !visited.has(parentId)) {
      visited.add(parentId);
      const parent = context.get(parentId);
      if (!parent) break;
      if (parent.type === "story")
        return parent.title ? { ...item, title: parent.title } : item;
      parentId = parent.parent;
    }
    return item;
  });
}

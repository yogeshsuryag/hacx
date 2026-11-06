export function mergeRetainedItems<T extends { id: string | number }>(current: T[], incoming: T[]): T[] {
  const updates = new Map(incoming.map(item => [item.id, item]));
  const loaded = new Map(current.map(item => [item.id, item]));
  return [...loaded.values()].map(item => updates.get(item.id) || item)
    .concat([...updates.values()].filter(item => !loaded.has(item.id)));
}

export function refreshRetainedItems<T extends { id: string | number }>(current: T[], incoming: T[]): T[] {
  const updates = new Map(incoming.map(item => [item.id, item]));
  return current.map(item => updates.get(item.id) || item);
}

export function remainingIds(ids: number[] = [], requested: number[] = []): number[] {
  const seen = new Set(requested);
  return ids.filter(id => { if (seen.has(id)) return false; seen.add(id); return true; });
}

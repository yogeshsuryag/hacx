export async function loadNotificationContexts<T>(
  ids: number[], cached: Set<number>, inFlight: Set<number>, fetchItem: (id: number) => Promise<T>,
  onItem: (id: number, item: T) => void, concurrency = 4,
) {
  const queue = [...new Set(ids)].filter(id => !cached.has(id) && !inFlight.has(id));
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift()!;
      inFlight.add(id);
      try { onItem(id, await fetchItem(id)); }
      catch { /* Parent context is optional. */ }
      finally { inFlight.delete(id); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
}

/**
 * L2 behind the edge cache: a D1 table of extraction results keyed by post id
 * and kind (versioned "link" for cards + Article view, "frame" for the in-app browser
 * check). D1's free tier allows 100k writes a day, so rows are written only on
 * a fresh, successful extraction (never for transient failures), oversize
 * values are skipped, and expired rows are swept rarely.
 */
export type CacheKind = "link" | `link-v${number}` | "frame";
export type PersistentCache = {
  get<T>(id: number, kind: CacheKind): Promise<T | undefined>;
  put(id: number, kind: CacheKind, value: unknown, ttlMs?: number): Promise<void>;
};
type D1Like = {
  prepare(sql: string): { bind(...values: unknown[]): { first<T>(): Promise<T | null>; run(): Promise<unknown> } };
};

export const PERSIST_TTL_MS = 6 * 60 * 60 * 1000;
/** D1 rows top out near 2 MB; keep well clear of that. */
export const PERSIST_MAX_BYTES = 900_000;

export function d1Cache(db: D1Like | undefined, now = () => Date.now(), sweepChance = 0.005): PersistentCache | undefined {
  if (!db) return undefined;
  return {
    async get<T>(id: number, kind: CacheKind) {
      try {
        const row = await db.prepare("SELECT value FROM link_cache WHERE id = ? AND kind = ? AND expires > ?").bind(id, kind, now()).first<{ value: string }>();
        return row ? JSON.parse(row.value) as T : undefined;
      } catch { return undefined; }
    },
    async put(id, kind, value, ttlMs = PERSIST_TTL_MS) {
      try {
        const json = JSON.stringify(value);
        if (json.length > PERSIST_MAX_BYTES) return;
        const at = now();
        await db.prepare("INSERT OR REPLACE INTO link_cache (id, kind, value, expires) VALUES (?, ?, ?, ?)").bind(id, kind, json, at + ttlMs).run();
        if (Math.random() < sweepChance) await db.prepare("DELETE FROM link_cache WHERE expires < ?").bind(at).run();
      } catch { /* The cache is best-effort; a failed write must not fail the request. */ }
    },
  };
}

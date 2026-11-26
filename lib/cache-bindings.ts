import { env } from "cloudflare:workers";
import { d1Cache, type PersistentCache } from "./persistent-cache.ts";

/** The production D1 L2 cache; off in dev so fixture runs never read stale rows. */
export function linkStore(): PersistentCache | undefined {
  if (import.meta.env?.DEV) return undefined;
  return d1Cache((env as { DB?: Parameters<typeof d1Cache>[0] }).DB);
}

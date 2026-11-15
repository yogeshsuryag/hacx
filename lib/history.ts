import type { ScrollPosition } from "./screen-cache.ts";

export type HacxEntry = { v: 1; key: string; index: number };
export type HistoryState = { [key: string]: unknown; hacx?: HacxEntry };
const STORAGE_KEY = "hacx-navigation-v1";
const SNAPSHOT_LIMIT = 40;

export function hacxEntry(state: unknown): HacxEntry | undefined {
  if (!state || typeof state !== "object") return;
  const entry = (state as HistoryState).hacx;
  return entry?.v === 1 && typeof entry.key === "string" && Number.isSafeInteger(entry.index) && entry.index >= 0
    ? entry : undefined;
}

export function stampEntry(state: unknown, index: number, key = newKey()): HistoryState {
  return { ...(state && typeof state === "object" ? state : {}), hacx: { v: 1, key, index } };
}

/** Preserve browser-selected history entries; only add metadata when absent. */
export function stateForPop(state: unknown): HistoryState {
  return hacxEntry(state) ? state as HistoryState : stampEntry(state, 0);
}

function newKey() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function backPolicy(state: unknown, back: () => void, home: () => void) {
  const entry = hacxEntry(state);
  if (entry && entry.index > 0) back();
  else home();
}

export type NavigationSnapshot = { v: 1; entries: Record<string, ScrollPosition> };
export function readNavigationSnapshot(storage: Pick<Storage, "getItem">): NavigationSnapshot {
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || "null");
    if (parsed?.v !== 1 || !parsed.entries || typeof parsed.entries !== "object") return { v: 1, entries: {} };
    const entries: Record<string, ScrollPosition> = {};
    for (const [key, value] of Object.entries(parsed.entries).slice(-SNAPSHOT_LIMIT)) {
      const item = value as ScrollPosition;
      if (typeof item?.top === "number" && Number.isFinite(item.top) && item.top >= 0) {
        entries[key] = { top: item.top, ...(typeof item.item === "string" ? { item: item.item } : {}), ...(typeof item.offset === "number" && Number.isFinite(item.offset) ? { offset: item.offset } : {}) };
      }
    }
    return { v: 1, entries };
  } catch { return { v: 1, entries: {} }; }
}

export function writeNavigationSnapshot(storage: Pick<Storage, "setItem">, entries: Record<string, ScrollPosition>) {
  const bounded = Object.fromEntries(Object.entries(entries).slice(-SNAPSHOT_LIMIT));
  try { storage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, entries: bounded } satisfies NavigationSnapshot)); } catch { /* Storage is optional; navigation remains in memory. */ }
}

export function createPopstateCoalescer<T>(capture: () => void, schedule: (callback: () => void) => void, commit: (value: T) => void) {
  let pending: T | undefined, scheduled = false;
  return (value: T) => {
    if (!scheduled) {
      capture();
      scheduled = true;
      schedule(() => {
        scheduled = false;
        const latest = pending;
        pending = undefined;
        if (latest !== undefined) commit(latest);
      });
    }
    pending = value;
  };
}

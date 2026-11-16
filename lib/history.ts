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

/**
 * Resolve the destination of an in-app back from the app's own current entry,
 * not the browser's history.state. WebKit keeps history.state stale until it
 * delivers a (sometimes much later) popstate, so reading it after a first back
 * can resolve the entry we just left and make a second back look like a no-op.
 */
export function resolveBackTarget<V>(
  current: HacxEntry | undefined,
  backTargets: Record<string, { view: V; entry: HacxEntry | undefined }>,
): { view: V; entry: HacxEntry | undefined } | undefined {
  return current && current.index > 0 ? backTargets[current.key] : undefined;
}

/**
 * Tracks entries whose view was applied synchronously by an in-app back. Their
 * popstates are consumed (ignored) whenever WebKit chooses to deliver them, so
 * a late popstate can never re-apply an older view over a newer one. Multiple
 * rapid backs arm multiple keys; each expected popstate consumes only its own
 * key, leaving genuine traversals (e.g. Forward) to the normal restore path.
 */
export function createBackPopGuard() {
  const ignored = new Set<string>();
  return {
    arm(destinationKey: string | null | undefined) {
      if (destinationKey) ignored.add(destinationKey);
    },
    consumePop(eventKey: string | undefined): boolean {
      if (!eventKey || !ignored.has(eventKey)) return false;
      ignored.delete(eventKey);
      return true;
    },
    clear() { ignored.clear(); },
    get pending() { return ignored.size; },
  };
}

/**
 * A real pointer double click fires click events with detail 1 then detail 2;
 * two deliberate back clicks (on different screens) each report detail 1. Only
 * the repeat click is suppressed, so a genuine double tap still pops one screen
 * while two separate Go backs both proceed.
 */
export function isRepeatBackClick(detail: number): boolean {
  return detail > 1;
}

/**
 * Holds the MouseEvent.detail of the click currently being dispatched. The
 * listener records every click, but the marker expires in a macrotask, e.g.
 * setTimeout 0 — NOT queueMicrotask, which runs between listener callbacks for
 * trusted events, before React's delegated onClick. Expiring after the whole
 * click dispatch means a double click on unrelated text can never leave a stale
 * detail behind for a later keyboard, swipe, or programmatic back — those read 0.
 * `endTask` is injected so the boundary is deterministic in tests.
 */
export function createBackClickTracker(endTask: (invalidate: () => void) => void) {
  let active: { detail: number; id: number } | undefined;
  let nextId = 0;
  return {
    record(detail: number) {
      const id = ++nextId;
      active = { detail, id };
      endTask(() => { if (active?.id === id) active = undefined; });
    },
    consume(): number {
      const detail = active?.detail ?? 0;
      active = undefined;
      return detail;
    },
  };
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

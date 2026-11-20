// Browser glue for For you signals: one call per interaction. UI code should
// only ever use these helpers, never touch the store directly.
import type { Item } from "../hn.ts";
import { emptyStore, loadStore, recordSignal, resetStore, saveStore, undoNotInterested, type ForYouStore, type SignalType } from "./signals.ts";

/** Fired on window after any change; For you listens and re-ranks. */
export const FORYOU_CHANGED = "hacx-foryou-changed";
type Storage = Parameters<typeof loadStore>[0];
const browserStorage = (): Storage => (typeof localStorage === "undefined" ? undefined : localStorage);
const notify = () => { if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(FORYOU_CHANGED)); };

/** Records one signal. Stories only (comments and jobs are ignored). Returns the new store. */
export function trackSignal(item: Pick<Item, "id" | "type" | "title" | "url">, type: SignalType, options: { dwellMs?: number; now?: number; storage?: Storage; silent?: boolean } = {}): ForYouStore {
  const storage = options.storage ?? browserStorage();
  const before = loadStore(storage);
  if (item.type !== "story" && item.type !== "poll") return before;
  const after = recordSignal(before, item, type, options.now ?? Date.now(), { dwellMs: options.dwellMs });
  if (after !== before) {
    saveStore(storage, after);
    // Ranking-changing signals re-rank immediately; passive ones wait for the next load.
    if (!options.silent && (type === "not_interested" || type === "show_more")) notify();
  }
  return after;
}
export function undoNotInterestedSignal(id: number, storage: Storage = browserStorage()): void {
  saveStore(storage, undoNotInterested(loadStore(storage), id));
  notify();
}
export function isHiddenForYou(id: number, storage: Storage = browserStorage()): boolean {
  return loadStore(storage).hidden.includes(id);
}
/** Settings "Reset For You". Followed topics (prefs.interests) are kept by the caller. */
export function resetForYou(storage: Storage = browserStorage()): void {
  resetStore(storage);
  notify();
}
export function forYouEventCount(storage: Storage = browserStorage()): number {
  return (loadStore(storage) ?? emptyStore()).events.length;
}

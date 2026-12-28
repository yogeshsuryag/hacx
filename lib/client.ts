import { defaultPreferences, type Preferences } from "./preferences.ts";
import type { Item, ThreadNode } from "./hn.ts";

export type Saved = {
  kind: string;
  target: string;
  data: unknown;
  created: number;
};

export function savedSearchEntry(query: string): Saved | null {
  const target = query.trim();
  return target
    ? { kind: "search", target, data: { query: target }, created: Date.now() }
    : null;
}

export function updateSavedItem(saved: Saved[], item: Item): Saved[] {
  return saved.map(entry => {
    if (!["bookmark", "read"].includes(entry.kind) || entry.target !== String(item.id)) return entry;
    const metadata = entry.data && typeof entry.data === "object" ? entry.data as { scroll?: number } : {};
    const data = { ...item, ...(entry.kind === "read" && typeof metadata.scroll === "number" ? { scroll: metadata.scroll } : {}) };
    return { ...entry, data };
  });
}

export type { Preferences } from "./preferences.ts";

export type { View } from "./navigation.ts";
export { viewFromURL, viewURL } from "./navigation.ts";

export type {
  HNUser,
  FeedPageResponse,
  SearchResponse,
  FollowingResponse,
  UserResponse,
  ItemResponse,
  BriefItemResponse,
  ChildrenResponse,
} from "./hn.ts";

export type FeedResponse = {
  items: Item[];
  more?: boolean;
  pages?: number;
  total?: number;
};

export type HacxPost = {
  id: string;
  username: string;
  item_id: number;
  body: string;
  created: number;
  item?: Item;
};

export type Composer = { item?: Item; quote?: boolean };

export type SyncEntry = { id: string; body: unknown };

export const defaults = defaultPreferences;

export const memory = new Map<string, { data: unknown; time: number }>();

const invalidated = new Map<string, number>();
let publication = 0;
const itemRevisions = new WeakMap<Item, number>();
export type ItemUpdate = { item: Item; revision: number };
export function displayedItem(original: Item, update?: ItemUpdate): Item {
  return update && (itemRevisions.get(original) ?? 0) < update.revision ? update.item : original;
}
function stampThreadNodes(nodes: ThreadNode[] | undefined, revision: number) {
  if (!Array.isArray(nodes)) return;
  for (const node of nodes) {
    if (!node || typeof node !== "object") continue;
    if (node.item && typeof node.item === "object") itemRevisions.set(node.item, revision);
    stampThreadNodes(node.children, revision);
  }
}
function stampPublicItems(data: unknown, revision: number) {
  if (!data || typeof data !== "object") return;
  const value = data as { item?: Item; items?: Item[]; comments?: Item[]; children?: ThreadNode[] };
  for (const item of [value.item, ...(value.items || []), ...(value.comments || [])])
    if (item && typeof item === "object") itemRevisions.set(item, revision);
  stampThreadNodes(value.children, revision);
}

export function invalidatePublicReads(id?: number) {
  publication++;
  for (const url of new Set([...memory.keys(), ...pending.keys()]))
    if (url.startsWith("/api/hn?")) invalidated.set(url, publication);
  if (id) invalidated.set(`/api/hn?action=item&id=${id}`, publication);
  return publication;
}

export const pending = new Map<string, Promise<unknown>>();

export const syncing = new Map<string, Promise<void>>();
const syncRevisions = new Map<string, number>();

export async function api<T>(
  url: string,
  body?: unknown,
  fresh = false,
): Promise<T> {
  const r = await fetch(url, {
    ...(fresh ? { cache: "no-store" } : {}),
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const data = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) {
    const err = new Error(data.error || "Something went wrong. Please try again.") as Error & { status?: number };
    err.status = r.status;
    throw err;
  }
  return data;
}

/** A cached GET already in memory, including a stale one, for instant paints. */
export function cached<T>(url: string): T | undefined {
  const hit = memory.get(url);
  return hit ? hit.data as T : undefined;
}

/** Warm the discussion thread so swipe-up / open-post can render without a loading flash. */
export function prefetchDiscussion(id: number) {
  if (!Number.isSafeInteger(id) || id < 1) return;
  void read(`/api/hn?action=thread&id=${id}`).catch(() => {});
}

/** Warm a profile so the shell can fill from cache the moment it opens. */
export function prefetchProfile(name?: string) {
  if (!name || !/^[\w-]{1,32}$/.test(name)) return;
  void read(`/api/hn?action=user&name=${encodeURIComponent(name)}`).catch(() => {});
}

export async function read<T>(url: string, force = false): Promise<T> {
  const revision = invalidated.get(url);
  force ||= revision !== undefined;
  const hit = memory.get(url);
  if (!force && hit && (Date.now() - hit.time < 60000 || !navigator.onLine))
    return hit.data as T;
  if (pending.has(url)) {
    if (!force) return pending.get(url) as Promise<T>;
    await pending.get(url)?.catch(() => {});
    if (pending.has(url)) return pending.get(url) as Promise<T>;
  }
  const target =
    force && url.startsWith("/api/hn?") ? `${url}&refresh=1` : url;
  const contentRevision = publication;
  const task = api<T>(target, undefined, force)
    .then((data) => {
      if (url.startsWith("/api/hn?")) stampPublicItems(data, contentRevision);
      if (memory.size > 500) {
        memory.clear();
        invalidated.clear();
      }
      memory.set(url, { data, time: Date.now() });
      if (invalidated.get(url) === revision) invalidated.delete(url);
      return data;
    })
    .finally(() => pending.delete(url));
  pending.set(url, task);
  return task;
}

export function stored<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}

export function saveLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Browser storage may be disabled. */
  }
}

export function queueSync(username: string, body: Record<string, unknown>) {
  syncRevisions.set(username, (syncRevisions.get(username) || 0) + 1);
  const key = `hacx-sync-${username}`;
  const prior = stored<SyncEntry[]>(key, []).filter((e) => {
    const b = e.body as Record<string, unknown>;
    return body.action === "preferences"
      ? b.action !== "preferences"
      : !(b.kind === body.kind && b.target === body.target);
  });
  saveLocal(key, [
    ...prior,
    { id: crypto.randomUUID(), body: { ...body, owner: username } },
  ]);
}

export function flushSyncQueue(username: string): Promise<void> {
  const running = syncing.get(username);
  if (running) return running;
  const key = `hacx-sync-${username}`;
  const task = (async () => {
    while (navigator.onLine) {
      const entry = stored<SyncEntry[]>(key, [])[0];
      if (!entry) return;
      await api("/api/social", entry.body);
      saveLocal(
        key,
        stored<SyncEntry[]>(key, []).filter((i) => i.id !== entry.id),
      );
    }
  })().finally(() => syncing.delete(username));
  syncing.set(username, task);
  return task;
}

type AccountSnapshot = { saved: Saved[]; preferences: Partial<Preferences> };

async function pullAccount(username: string): Promise<AccountSnapshot> {
  for (let attempt = 0; attempt < 3; attempt++) {
    await flushSyncQueue(username);
    if (stored<SyncEntry[]>(`hacx-sync-${username}`, []).length)
      throw new Error("Connect to the internet to finish syncing your library.");
    const revision = syncRevisions.get(username) || 0;
    const remote = await api<AccountSnapshot>(
      `/api/social?owner=${encodeURIComponent(username)}`,
    );
    if (revision === (syncRevisions.get(username) || 0)) return remote;
  }
  throw new Error("Your library changed during sync. Please try again.");
}

export async function syncAccount(username: string, importGuest = false) {
  let remote = await pullAccount(username);
  const importKey = `hacx-guest-import-${username}`;
  const identity = (entry: Saved) =>
    JSON.stringify([entry.kind, entry.target, entry.created]);
  const guest = stored<Saved[]>("hacx-library-guest", []);
  if (importGuest) saveLocal(importKey, guest.map(identity));
  const pending = new Set(stored<string[]>(importKey, []));
  if (pending.size) {
    for (const entry of guest.filter((saved) => pending.has(identity(saved)))) {
      if (!remote.saved.some(
        (saved) => saved.kind === entry.kind && saved.target === entry.target,
      )) {
        await api("/api/social", {
          kind: entry.kind,
          target: entry.target,
          data: entry.data,
          owner: username,
        });
        remote.saved.push(entry);
      }
      // Consume only acknowledged imports; failed and newer guest edits remain recoverable.
      saveLocal(`hacx-library-${username}`, remote.saved);
      const signature = JSON.stringify(entry);
      saveLocal(
        "hacx-library-guest",
        stored<Saved[]>("hacx-library-guest", [])
          .filter((saved) => JSON.stringify(saved) !== signature),
      );
    }
    saveLocal(importKey, []);
    remote = await pullAccount(username);
  }
  saveLocal(`hacx-library-${username}`, remote.saved);
  return remote;
}

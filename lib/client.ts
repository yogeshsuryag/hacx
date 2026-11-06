import { defaultPreferences, type Preferences } from "./preferences.ts";
import type { Item } from "./hn.ts";

export type Saved = {
  kind: string;
  target: string;
  data: unknown;
  created: number;
};

export type { Preferences } from "./preferences.ts";

export type View = { screen: string; id?: number; name?: string; q?: string };

export type HNUser = {
  id: string;
  created: number;
  karma: number;
  about?: string;
  submitted: number[];
};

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

export function invalidatePublicReads(id?: number) {
  publication++;
  for (const url of new Set([...memory.keys(), ...pending.keys()]))
    if (url.startsWith("/api/hn?")) invalidated.set(url, publication);
  if (id) invalidated.set(`/api/hn?action=item&id=${id}`, publication);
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
  const data = (await r.json()) as T & { error?: string };
  if (!r.ok)
    throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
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
  const task = api<T>(target, undefined, force)
    .then((data) => {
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

export function viewFromURL(): View {
  const p = new URLSearchParams(location.search);
  if (p.has("post")) return { screen: "post", id: Number(p.get("post")) };
  if (p.has("user")) return { screen: "profile", name: p.get("user")! };
  return { screen: p.get("view") || "home", q: p.get("q") || "" };
}

export function viewURL(v: View) {
  const p = new URLSearchParams();
  if (v.screen === "post") p.set("post", String(v.id));
  else if (v.screen === "profile" && v.name) p.set("user", v.name);
  else if (v.screen !== "home") p.set("view", v.screen);
  if (v.q) p.set("q", v.q);
  return p.size ? `/?${p}` : "/";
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

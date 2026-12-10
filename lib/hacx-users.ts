"use client";
import { useEffect, useSyncExternalStore } from "react";

/** Which usernames have a hacx profile. Batched, de-duplicated and cached for the session. */
type Known = { hacx: boolean; avatar: number };
const known = new Map<string, Known>();
const queued = new Set<string>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
const VALID = /^[\w-]{1,32}$/;

const notify = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

async function flush() {
  timer = undefined;
  const names = [...queued].sort();
  queued.clear();
  for (let i = 0; i < names.length; i += 100) {
    const batch = names.slice(i, i + 100);
    try {
      const r = await fetch(`/api/profile?users=${batch.join(",")}`);
      const d = (await r.json()) as { hacx?: string[]; avatars?: Record<string, number> };
      const hacx = new Set(r.ok ? d.hacx : []);
      for (const n of batch) known.set(n, { hacx: hacx.has(n), avatar: (r.ok && d.avatars?.[n]) || 0 });
    } catch {
      for (const n of batch) known.set(n, { hacx: false, avatar: 0 });
    }
  }
  notify();
}

export function markHacxUser(name: string, avatar?: number) { known.set(name, { hacx: true, avatar: avatar ?? known.get(name)?.avatar ?? 0 }); notify(); }

function useKnown<T>(name: string | null | undefined, pick: (k?: Known) => T, server: T): T {
  const value = useSyncExternalStore(subscribe, () => pick(name ? known.get(name) : undefined), () => server);
  useEffect(() => {
    if (!name || !VALID.test(name) || known.has(name) || queued.has(name)) return;
    queued.add(name);
    timer ??= setTimeout(() => void flush(), 60);
  }, [name]);
  return value;
}

export const useIsHacxUser = (name?: string | null) => useKnown(name, (k) => k?.hacx === true, false);
/** Version of the uploaded avatar (0 = none), from the same batched lookup. */
export const useAvatarVersion = (name?: string | null) => useKnown(name, (k) => k?.avatar || 0, 0);

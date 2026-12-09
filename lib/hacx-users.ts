"use client";
import { useEffect, useSyncExternalStore } from "react";

/** Which usernames have a hacx profile. Batched, de-duplicated and cached for the session. */
const known = new Map<string, boolean>();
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
      const d = (await r.json()) as { hacx?: string[] };
      const hacx = new Set(r.ok ? d.hacx : []);
      for (const n of batch) known.set(n, hacx.has(n));
    } catch {
      for (const n of batch) known.set(n, false);
    }
  }
  notify();
}

export function markHacxUser(name: string) { known.set(name, true); notify(); }

export function useIsHacxUser(name?: string | null): boolean {
  const value = useSyncExternalStore(subscribe, () => (name ? known.get(name) === true : false), () => false);
  useEffect(() => {
    if (!name || !VALID.test(name) || known.has(name) || queued.has(name)) return;
    queued.add(name);
    timer ??= setTimeout(() => void flush(), 60);
  }, [name]);
  return value;
}

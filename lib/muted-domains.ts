"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

export type MutedDomainsState = {
  hidden: (url?: string) => boolean;
  domains: readonly string[];
  mute: (url: string) => boolean;
  unmute: (domain: string) => void;
};

type CacheEntry = {
  domains: readonly string[];
  set: ReadonlySet<string>;
};

const STORAGE_PREFIX = "hacx-muted-domains-v1:";
const EMPTY_DOMAINS: readonly string[] = Object.freeze([]);
const EMPTY_SET: ReadonlySet<string> = new Set();
const EMPTY_ENTRY: CacheEntry = { domains: EMPTY_DOMAINS, set: EMPTY_SET };

const cache = new Map<string, CacheEntry>();
const listeners = new Map<string, Set<() => void>>();
let storageBound = false;

function scopeOf(owner?: string): string {
  const name = owner?.trim().toLowerCase();
  return name ? `user:${name}` : "guest";
}

export function mutedDomainsStorageKey(owner?: string): string {
  return `${STORAGE_PREFIX}${scopeOf(owner)}`;
}

function getStorage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function cleanHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "").replace(/\.+$/, "");
}

/** Extracts a normalized exact host from an http(s) URL, or "" if invalid. */
export function mutedHost(url?: string): string {
  if (typeof url !== "string") return "";
  const trimmed = url.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return cleanHostname(parsed.hostname);
  } catch {
    return "";
  }
}

/** Normalizes either an http(s) URL or a bare hostname to an exact host. */
export function normalizeMutedDomain(input?: string): string {
  if (typeof input !== "string") return "";
  const trimmed = input.trim();
  if (!trimmed) return "";
  if (trimmed.includes("://")) return mutedHost(trimmed);
  if (/^[a-z][a-z\d+.-]*:(?!\d+(?:[/?#]|$))/i.test(trimmed)) return "";
  if (/\s/.test(trimmed)) return "";
  try {
    const parsed = new URL(`https://${trimmed}`);
    return cleanHostname(parsed.hostname);
  } catch {
    return "";
  }
}

function buildEntry(list: Iterable<string>): CacheEntry {
  const unique = new Set<string>();
  for (const raw of list) {
    const host = normalizeMutedDomain(raw);
    if (host) unique.add(host);
  }
  if (unique.size === 0) return EMPTY_ENTRY;
  const domains = Object.freeze([...unique].sort());
  return { domains, set: new Set(domains) };
}

function parseRaw(raw: string | null): CacheEntry {
  if (!raw) return EMPTY_ENTRY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_ENTRY;
    return buildEntry(parsed.filter((item): item is string => typeof item === "string"));
  } catch {
    return EMPTY_ENTRY;
  }
}

function getEntry(scope: string): CacheEntry {
  const hit = cache.get(scope);
  if (hit) return hit;
  const storage = getStorage();
  if (!storage) return EMPTY_ENTRY;
  let raw: string | null = null;
  try {
    raw = storage.getItem(`${STORAGE_PREFIX}${scope}`);
  } catch {
    raw = null;
  }
  const entry = parseRaw(raw);
  cache.set(scope, entry);
  return entry;
}

function persistEntry(scope: string, entry: CacheEntry) {
  const storage = getStorage();
  if (!storage) return;
  const key = `${STORAGE_PREFIX}${scope}`;
  try {
    if (entry.domains.length === 0) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, JSON.stringify(entry.domains));
    }
  } catch {
    /* Browser storage may be unavailable or full. */
  }
}

function notifyScope(scope: string) {
  const subs = listeners.get(scope);
  if (!subs) return;
  for (const fn of subs) fn();
}

function handleStorage(event: StorageEvent) {
  if (event.key === null) {
    cache.clear();
    for (const scope of listeners.keys()) notifyScope(scope);
    return;
  }
  if (!event.key.startsWith(STORAGE_PREFIX)) return;
  const scope = event.key.slice(STORAGE_PREFIX.length);
  const next = parseRaw(event.newValue);
  const prev = cache.get(scope);
  cache.set(scope, next);
  if (
    prev &&
    prev.domains.length === next.domains.length &&
    prev.domains.every((d, i) => d === next.domains[i])
  ) {
    return;
  }
  notifyScope(scope);
}

function syncStorageListener() {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
  const hasAny = listeners.size > 0;
  if (hasAny && !storageBound) {
    window.addEventListener("storage", handleStorage);
    storageBound = true;
  } else if (!hasAny && storageBound) {
    window.removeEventListener("storage", handleStorage);
    storageBound = false;
  }
}

function subscribeScope(scope: string, listener: () => void): () => void {
  let subs = listeners.get(scope);
  if (!subs) {
    subs = new Set();
    listeners.set(scope, subs);
  }
  subs.add(listener);
  syncStorageListener();
  return () => {
    subs.delete(listener);
    if (subs.size === 0) listeners.delete(scope);
    syncStorageListener();
  };
}

function muteForScope(url: string, scope: string): boolean {
  const host = mutedHost(url);
  if (!host) return false;
  const current = getEntry(scope);
  if (current.set.has(host)) return false;
  const next = buildEntry([...current.domains, host]);
  cache.set(scope, next);
  persistEntry(scope, next);
  notifyScope(scope);
  return true;
}

function unmuteForScope(domain: string, scope: string): void {
  const host = normalizeMutedDomain(domain);
  if (!host) return;
  const current = getEntry(scope);
  if (!current.set.has(host)) return;
  const next = buildEntry(current.domains.filter((item) => item !== host));
  cache.set(scope, next);
  persistEntry(scope, next);
  notifyScope(scope);
}

export function subscribeMutedDomains(owner: string | undefined, listener: () => void): () => void {
  return subscribeScope(scopeOf(owner), listener);
}

export function getMutedDomainsSnapshot(owner?: string): readonly string[] {
  return getEntry(scopeOf(owner)).domains;
}

export function getServerMutedDomainsSnapshot(): readonly string[] {
  return EMPTY_DOMAINS;
}

export function isDomainMuted(url: string | undefined, owner?: string): boolean {
  const entry = getEntry(scopeOf(owner));
  if (!url || entry.domains.length === 0) return false;
  const host = mutedHost(url);
  return host !== "" && entry.set.has(host);
}

export function muteDomain(url: string, owner?: string): boolean {
  return muteForScope(url, scopeOf(owner));
}

export function unmuteDomain(domain: string, owner?: string): void {
  unmuteForScope(domain, scopeOf(owner));
}

/** Clears the in-memory cache (for tests or storage resets). */
export function resetMutedDomainsCache(): void {
  cache.clear();
}

export function useMutedDomains(owner?: string): MutedDomainsState {
  const scope = scopeOf(owner);
  const subscribe = useCallback(
    (listener: () => void) => subscribeScope(scope, listener),
    [scope],
  );
  const getSnapshot = useCallback(
    () => getEntry(scope).domains,
    [scope],
  );
  const domains = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerMutedDomainsSnapshot,
  );
  const set = useMemo(
    () => (domains.length === 0 ? EMPTY_SET : new Set(domains)),
    [domains],
  );
  const hidden = useCallback(
    (url?: string) => {
      if (!url || set.size === 0) return false;
      const host = mutedHost(url);
      return host !== "" && set.has(host);
    },
    [set],
  );
  const mute = useCallback((url: string) => muteForScope(url, scope), [scope]);
  const unmute = useCallback((domain: string) => unmuteForScope(domain, scope), [scope]);
  return useMemo(
    () => ({ hidden, domains, mute, unmute }),
    [hidden, domains, mute, unmute],
  );
}

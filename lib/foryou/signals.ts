// For You learned signals: a small local event log turned into topic and
// domain affinities with exponential time decay. Pure except load/save,
// which take a Storage-like object so tests can pass a fake.
import type { Item } from "../hn.ts";
import { domainOf, matchedTopics } from "./classify.ts";

export const STORAGE_KEY = "hacx-foryou-v1";
export const STORE_VERSION = 1;
export const MAX_EVENTS = 500;
export const MAX_AGE_DAYS = 60;
export const MAX_IDS = 500;
export const HALF_LIFE_DAYS = 14;
/** Same item + same signal within this window counts once (dwell keeps the max). */
export const DEDUPE_MS = 30 * 60 * 1000;
/** tanh(raw / scale): raw evidence of `scale` points ~= 0.76 affinity. */
export const TOPIC_SCALE = 10;
export const DOMAIN_SCALE = 6;
/** A followed topic starts at this affinity (then learned evidence adds on). */
export const FOLLOW_PRIOR = 0.6;
/** A second topic on an event counts for this share of the weight. */
export const SECONDARY_SHARE = 0.5;
export const DAY_MS = 86_400_000;

export type SignalType =
  | "open_post" | "open_link" | "dwell" | "expand_comments" | "upvote"
  | "bookmark" | "share" | "show_more" | "quick_skip" | "not_interested";

export const SIGNAL_WEIGHTS: Record<SignalType, number> = {
  open_post: 3,
  open_link: 4,
  dwell: 1, // scaled 1..3 by dwellWeight()
  expand_comments: 2,
  upvote: 5,
  bookmark: 6,
  share: 5,
  show_more: 8,
  quick_skip: -0.5,
  not_interested: -10,
};
export const DWELL_MIN_MS = 8_000;
export const DWELL_FULL_MS = 30_000;
export const DWELL_MAX_WEIGHT = 3;
export const QUICK_SKIP_MS = 1_000;

export type ForYouEvent = {
  /** epoch ms */
  t: number;
  id: number;
  type: SignalType;
  /** primary topic first; at most two */
  topics: string[];
  domain: string;
  w: number;
};
export type ForYouStore = {
  v: typeof STORE_VERSION;
  events: ForYouEvent[];
  /** "Not interested" item ids, newest last; hidden from For you forever. */
  hidden: number[];
  /** Posts the person opened, newest last; lightly demoted. */
  opened: number[];
};
export type AffinityProfile = {
  /** topic -> affinity in [-1, 1] */
  topics: Record<string, number>;
  /** domain -> affinity in [-1, 1] */
  domains: Record<string, number>;
  followed: string[];
  hidden: Set<number>;
  opened: Set<number>;
  /** events that still carry weight (after pruning) */
  eventCount: number;
};
type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function emptyStore(): ForYouStore {
  return { v: STORE_VERSION, events: [], hidden: [], opened: [] };
}

/** 1 at DWELL_MIN_MS rising linearly to DWELL_MAX_WEIGHT at DWELL_FULL_MS; 0 below the minimum. */
export function dwellWeight(ms: number): number {
  if (!(ms >= DWELL_MIN_MS)) return 0;
  const span = Math.min(1, (ms - DWELL_MIN_MS) / (DWELL_FULL_MS - DWELL_MIN_MS));
  return Math.round((1 + (DWELL_MAX_WEIGHT - 1) * span) * 100) / 100;
}

export function decay(ageMs: number, halfLifeDays = HALF_LIFE_DAYS): number {
  return Math.pow(0.5, Math.max(0, ageMs) / (halfLifeDays * DAY_MS));
}

const SIGNALS = new Set(Object.keys(SIGNAL_WEIGHTS));
const isEvent = (e: unknown): e is ForYouEvent => {
  const v = e as ForYouEvent;
  return !!v && typeof v === "object" && Number.isFinite(v.t) && Number.isSafeInteger(v.id) &&
    SIGNALS.has(v.type) && Array.isArray(v.topics) && v.topics.every(t => typeof t === "string") &&
    typeof v.domain === "string" && Number.isFinite(v.w);
};
const ids = (value: unknown) => Array.isArray(value) ? value.filter(Number.isSafeInteger).slice(-MAX_IDS) as number[] : [];

/** Validates anything read from storage; unknown shapes become an empty store. */
export function parseStore(raw: unknown): ForYouStore {
  const value = raw as Partial<ForYouStore> | null;
  if (!value || typeof value !== "object" || value.v !== STORE_VERSION) return emptyStore();
  return {
    v: STORE_VERSION,
    events: Array.isArray(value.events) ? value.events.filter(isEvent).map(e => ({ ...e, topics: e.topics.slice(0, 2) })) : [],
    hidden: ids(value.hidden),
    opened: ids(value.opened),
  };
}

/** Drops events older than MAX_AGE_DAYS and keeps the newest MAX_EVENTS. */
export function pruneStore(store: ForYouStore, now: number): ForYouStore {
  const oldest = now - MAX_AGE_DAYS * DAY_MS;
  const events = store.events.filter(e => e.t >= oldest).sort((a, b) => a.t - b.t).slice(-MAX_EVENTS);
  return { ...store, events, hidden: store.hidden.slice(-MAX_IDS), opened: store.opened.slice(-MAX_IDS) };
}

const pushId = (list: number[], id: number) => [...list.filter(x => x !== id), id].slice(-MAX_IDS);

/**
 * Returns a new store with the signal recorded. `dwellMs` is required for
 * "dwell" (below DWELL_MIN_MS nothing is recorded). Repeats of the same
 * item+signal inside DEDUPE_MS are ignored, except dwell which keeps the max.
 */
export function recordSignal(
  store: ForYouStore,
  item: Pick<Item, "id" | "type" | "title" | "url">,
  type: SignalType,
  now: number,
  options: { dwellMs?: number } = {},
): ForYouStore {
  const w = type === "dwell" ? dwellWeight(options.dwellMs ?? 0) : SIGNAL_WEIGHTS[type];
  if (!w) return store;
  // Unclassified stories carry no topic evidence, so a "Not interested" on one
  // never poisons the fallback topic; their domain still learns.
  const topics = matchedTopics(item).slice(0, 2).map(t => t.topic);
  const event: ForYouEvent = { t: now, id: item.id, type, topics, domain: domainOf(item.url), w };
  let events = store.events;
  const recent = events.findIndex(e => e.id === item.id && e.type === type && now - e.t < DEDUPE_MS);
  if (recent >= 0) {
    if (type !== "dwell" || events[recent].w >= w) return store;
    events = events.filter((_, index) => index !== recent);
  }
  const next: ForYouStore = {
    ...store,
    events: [...events, event],
    hidden: type === "not_interested" ? pushId(store.hidden, item.id) : store.hidden,
    opened: type === "open_post" || type === "open_link" ? pushId(store.opened, item.id) : store.opened,
  };
  return pruneStore(next, now);
}

/** Undo for "Not interested": drops its event and un-hides the item. */
export function undoNotInterested(store: ForYouStore, id: number): ForYouStore {
  return {
    ...store,
    events: store.events.filter(e => !(e.id === id && e.type === "not_interested")),
    hidden: store.hidden.filter(x => x !== id),
  };
}

/**
 * affinity(topic) = clamp(tanh(Σ w·decay·share / TOPIC_SCALE) + (followed ? FOLLOW_PRIOR : 0), -1, 1)
 * affinity(domain) = tanh(Σ w·decay / DOMAIN_SCALE); text posts ("" domain) are ignored.
 */
export function buildProfile(store: ForYouStore, followed: readonly string[], now: number): AffinityProfile {
  const live = pruneStore(store, now).events;
  const topicRaw: Record<string, number> = {}, domainRaw: Record<string, number> = {};
  for (const e of live) {
    const value = e.w * decay(now - e.t);
    e.topics.forEach((topic, index) => {
      topicRaw[topic] = (topicRaw[topic] || 0) + value * (index === 0 ? 1 : SECONDARY_SHARE);
    });
    if (e.domain) domainRaw[e.domain] = (domainRaw[e.domain] || 0) + value;
  }
  const round = (x: number) => Math.round(x * 1e4) / 1e4;
  const topics: Record<string, number> = {};
  for (const topic of new Set([...Object.keys(topicRaw), ...followed])) {
    const learned = Math.tanh((topicRaw[topic] || 0) / TOPIC_SCALE);
    topics[topic] = round(Math.max(-1, Math.min(1, learned + (followed.includes(topic) ? FOLLOW_PRIOR : 0))));
  }
  const domains: Record<string, number> = {};
  for (const [domain, raw] of Object.entries(domainRaw)) domains[domain] = round(Math.tanh(raw / DOMAIN_SCALE));
  return {
    topics, domains, followed: [...followed],
    hidden: new Set(store.hidden), opened: new Set(store.opened),
    eventCount: live.length,
  };
}

export function loadStore(storage: StorageLike | undefined): ForYouStore {
  try {
    return parseStore(JSON.parse(storage?.getItem(STORAGE_KEY) || "null"));
  } catch {
    return emptyStore();
  }
}
export function saveStore(storage: StorageLike | undefined, store: ForYouStore): void {
  try { storage?.setItem(STORAGE_KEY, JSON.stringify(store)); } catch { /* quota or private mode */ }
}
/** "Reset For You": forgets learned signals and hidden posts; followed topics live in prefs and stay. */
export function resetStore(storage: StorageLike | undefined): ForYouStore {
  try { storage?.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  return emptyStore();
}

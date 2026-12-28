import { domain, type Item } from "./hn.ts";
import { viewURL } from "./navigation.ts";

const DEFAULT_TYPES = new Set(["story", "job", "poll"]);
const TRACKING_PARAMS = new Set(["fbclid", "gclid", "mc_cid", "mc_eid", "igshid", "ref", "ref_src", "source"]);
const CATCH_UP_STORAGE_PREFIX = "hacx-catch-up-v1:";
const MAX_UNIX_SECONDS = 1e11;

/** Minimum absence in Unix seconds before showing a catch-up summary. */
export const CATCH_UP_MIN_AWAY_SEC = 30 * 60;
/** Heartbeat write throttle in Unix seconds while actively viewing For You. */
export const CATCH_UP_HEARTBEAT_SEC = 60;
/** Dwell delay (ms) before advancing lastVisit for an uncommitted catch-up visit. */
export const CATCH_UP_COMMIT_DELAY_MS = 15_000;
/** Clock-skew allowance (seconds) when bounding story times during dismissal. */
export const CATCH_UP_MAX_CLOCK_SKEW_SEC = 60 * 60;

export type CatchUpRecord = {
  v: 1;
  /** Unix seconds matching HN Item.time. */
  lastVisit: number;
  /** Unix seconds up to which catch-up summaries were dismissed (0 if none). */
  dismissedUntil: number;
};

export type CatchUpSession = {
  ownerKey: string;
  /** Unix seconds cutoff for unseen stories, or null when no catch-up should show. */
  since: number | null;
  dismissed: boolean;
  /** Unix seconds when this owner was last active in the foreground on For You. */
  lastActive: number;
  /** True once `lastVisit` has been committed for the current visit. */
  committed: boolean;
};

export type CatchUpStorage = Pick<Storage, "getItem" | "setItem">;

export type CatchUpEntry = {
  id: number;
  title: string;
  by: string | null;
  time: number;
  score: number;
  comments: number;
  url: string | null;
  domain: string | null;
  normalizedUrl: string | null;
  discussionHref: string;
};

export type CatchUpGroup = {
  key: string;
  normalizedUrl: string | null;
  domain: string | null;
  primary: CatchUpEntry;
  items: CatchUpEntry[];
  duplicateCount: number;
  authors: string[];
  totalScore: number;
  totalComments: number;
  latestTime: number;
};

export type CatchUpSummary = {
  since: number;
  until: number;
  totalItems: number;
  duplicateCount: number;
  groups: CatchUpGroup[];
  allGroups: CatchUpGroup[];
};

export type CatchUpOptions = {
  /** Unix seconds matching HN Item.time. Items strictly newer than `since` qualify. */
  since: number;
  /** Maximum top groups in `groups` (all groups remain in `allGroups`). */
  limit?: number;
  /** Allowed HN item types (default: story, job, poll). */
  types?: readonly string[];
};

function parseSafeHttpUrl(raw?: string): URL | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.username || parsed.password ? null : parsed;
  } catch {
    return null;
  }
}

export function normalizeStoryUrl(raw?: string): string | null {
  const parsed = parseSafeHttpUrl(raw);
  if (!parsed) return null;
  parsed.protocol = "https:";
  parsed.hostname = parsed.hostname.replace(/^www\./, "").replace(/\.$/, "");
  parsed.hash = "";
  parsed.pathname = parsed.pathname.replace(/\/+$/, "") || "/";
  const kept = [...parsed.searchParams.entries()].filter(([k]) => {
    const lower = k.toLowerCase();
    return !lower.startsWith("utm_") && !TRACKING_PARAMS.has(lower);
  });
  kept.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  parsed.search = "";
  for (const [k, v] of kept) parsed.searchParams.append(k, v);
  return parsed.toString();
}

const numOrZero = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);
const commentsOf = (i: Item) => (typeof i.descendants === "number" && Number.isFinite(i.descendants) ? Math.max(0, Math.floor(i.descendants)) : Array.isArray(i.kids) ? i.kids.length : 0);
const compareEntries = (a: CatchUpEntry, b: CatchUpEntry) => b.score - a.score || b.comments - a.comments || b.time - a.time || a.id - b.id;
const groupRank = (g: CatchUpGroup) => g.totalScore + g.totalComments * 0.5;
const compareGroups = (a: CatchUpGroup, b: CatchUpGroup) => groupRank(b) - groupRank(a) || b.totalComments - a.totalComments || b.latestTime - a.latestTime || a.primary.id - b.primary.id;

export function toUnixSeconds(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  const sec = Math.floor(ms / 1000);
  return sec < MAX_UNIX_SECONDS ? sec : 0;
}

export function sanitizeUnixSeconds(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value >= MAX_UNIX_SECONDS) return 0;
  return Math.floor(value);
}

export function catchUpStorageKey(owner?: string): string {
  const clean = typeof owner === "string" ? owner.trim().toLowerCase() : "";
  return `${CATCH_UP_STORAGE_PREFIX}${clean ? `user:${encodeURIComponent(clean)}` : "guest"}`;
}

export function parseCatchUpRecord(raw: string | null): CatchUpRecord | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const data = parsed as { v?: unknown; lastVisit?: unknown; dismissedUntil?: unknown };
    if (data.v !== 1) return null;
    const lastVisit = sanitizeUnixSeconds(data.lastVisit);
    if (lastVisit <= 0) return null;
    return { v: 1, lastVisit, dismissedUntil: sanitizeUnixSeconds(data.dismissedUntil) };
  } catch {
    return null;
  }
}

export function readCatchUpRecord(storage: CatchUpStorage | null | undefined, ownerKey: string): CatchUpRecord | null {
  if (!storage) return null;
  try {
    return parseCatchUpRecord(storage.getItem(ownerKey));
  } catch {
    return null;
  }
}

export function writeCatchUpRecord(storage: CatchUpStorage | null | undefined, ownerKey: string, record: CatchUpRecord): boolean {
  if (!storage) return false;
  const lastVisit = sanitizeUnixSeconds(record.lastVisit);
  if (lastVisit <= 0) return false;
  const clean: CatchUpRecord = { v: 1, lastVisit, dismissedUntil: sanitizeUnixSeconds(record.dismissedUntil) };
  try {
    storage.setItem(ownerKey, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

export function latestStoryTime(items: readonly Item[], maxTime = MAX_UNIX_SECONDS - 1): number {
  const cap = Number.isFinite(maxTime) ? Math.min(maxTime, MAX_UNIX_SECONDS - 1) : MAX_UNIX_SECONDS - 1;
  let latest = 0;
  for (const item of items) {
    if (!item || !Number.isSafeInteger(item.id) || item.id <= 0 || item.deleted || item.dead) continue;
    if (!DEFAULT_TYPES.has(item.type)) continue;
    const time = sanitizeUnixSeconds(item.time);
    if (time > latest && time <= cap) latest = time;
  }
  return latest;
}

export function isDismissedByRecord(session: CatchUpSession, record: CatchUpRecord | null): boolean {
  if (!record || session.since === null || session.dismissed) return false;
  return record.dismissedUntil > session.since;
}

export function resolveCatchUpVisit(input: {
  ownerKey: string;
  record: CatchUpRecord | null;
  nowSec: number;
  minAwaySec?: number;
  previous?: CatchUpSession | null;
}): { session: CatchUpSession; seedRecord?: CatchUpRecord } {
  const now = sanitizeUnixSeconds(input.nowSec);
  const minAway = typeof input.minAwaySec === "number" && Number.isFinite(input.minAwaySec)
    ? Math.max(0, Math.floor(input.minAwaySec))
    : CATCH_UP_MIN_AWAY_SEC;
  const prev = input.previous && input.previous.ownerKey === input.ownerKey ? input.previous : null;

  if (now <= 0) {
    return {
      session: prev ?? { ownerKey: input.ownerKey, since: null, dismissed: false, lastActive: 0, committed: true },
    };
  }

  if (!input.record) {
    if (prev) return { session: prev };
    return {
      session: { ownerKey: input.ownerKey, since: null, dismissed: false, lastActive: now, committed: true },
      seedRecord: { v: 1, lastVisit: now, dismissedUntil: 0 },
    };
  }

  const record = input.record;
  if (prev) {
    if (isDismissedByRecord(prev, record)) {
      return {
        session: { ownerKey: input.ownerKey, since: null, dismissed: true, lastActive: Math.max(prev.lastActive, now), committed: true },
      };
    }
    const reference = Math.max(prev.lastActive, record.lastVisit);
    if (now - reference < minAway) {
      const lastActive = Math.max(prev.lastActive, now);
      return { session: lastActive === prev.lastActive ? prev : { ...prev, lastActive } };
    }
  }

  const effectiveSince = Math.max(record.lastVisit, record.dismissedUntil);
  if (effectiveSince <= 0 || now - effectiveSince < minAway) {
    return {
      session: { ownerKey: input.ownerKey, since: null, dismissed: false, lastActive: now, committed: true },
    };
  }

  return {
    session: { ownerKey: input.ownerKey, since: effectiveSince, dismissed: false, lastActive: now, committed: false },
  };
}

export function buildDismissRecord(
  existing: CatchUpRecord | null,
  params: { since: number | null; items: readonly Item[]; nowSec: number },
): CatchUpRecord {
  const now = sanitizeUnixSeconds(params.nowSec);
  const since = sanitizeUnixSeconds(params.since);
  const latest = now > 0 ? latestStoryTime(params.items, now + CATCH_UP_MAX_CLOCK_SKEW_SEC) : latestStoryTime(params.items);
  return {
    v: 1,
    lastVisit: Math.max(existing?.lastVisit ?? 0, now),
    dismissedUntil: Math.max(existing?.dismissedUntil ?? 0, since, latest, now),
  };
}

export function buildCatchUp(items: readonly Item[], options: CatchUpOptions): CatchUpSummary {
  const since = sanitizeUnixSeconds(options.since);
  const limit = typeof options.limit === "number" && Number.isFinite(options.limit) ? Math.max(0, Math.floor(options.limit)) : 5;
  const allowed = options.types ? new Set(options.types) : DEFAULT_TYPES;

  const byId = new Map<number, Item>();
  const deadAt = new Map<number, number>();
  for (const item of items) {
    if (!item || !Number.isSafeInteger(item.id) || item.id <= 0) continue;
    if (item.deleted || item.dead) {
      const t = Number.isFinite(item.time) ? item.time : Infinity;
      deadAt.set(item.id, Math.max(deadAt.get(item.id) ?? -Infinity, t));
      const live = byId.get(item.id);
      if (live && t >= live.time) byId.delete(item.id);
      continue;
    }
    if (!Number.isFinite(item.time) || item.time >= MAX_UNIX_SECONDS || item.time <= since || !allowed.has(item.type)) continue;
    const tomb = deadAt.get(item.id);
    if (tomb !== undefined && tomb >= item.time) continue;
    const prev = byId.get(item.id);
    if (!prev || item.time > prev.time || (item.time === prev.time && (numOrZero(item.score) > numOrZero(prev.score) || (numOrZero(item.score) === numOrZero(prev.score) && commentsOf(item) > commentsOf(prev))))) {
      byId.set(item.id, item);
    }
  }

  const buckets = new Map<string, CatchUpEntry[]>();
  for (const item of byId.values()) {
    const safe = parseSafeHttpUrl(item.url);
    const url = safe ? safe.href : null;
    const normalizedUrl = url ? normalizeStoryUrl(url) : null;
    const entry: CatchUpEntry = {
      id: item.id, title: item.title?.trim() || "(untitled)", by: item.by?.trim() || null,
      time: item.time, score: numOrZero(item.score), comments: commentsOf(item), url,
      domain: url ? domain(url) : null, normalizedUrl,
      discussionHref: viewURL({ screen: "post", id: item.id }),
    };
    const key = normalizedUrl ?? `id:${entry.id}`;
    const list = buckets.get(key);
    if (list) list.push(entry); else buckets.set(key, [entry]);
  }

  let until = since, totalItems = 0;
  const allGroups: CatchUpGroup[] = [];
  for (const [key, list] of buckets.entries()) {
    list.sort(compareEntries);
    const primary = list[0];
    const authors = [...new Set(list.map((e) => e.by).filter((by): by is string => Boolean(by)))];
    const totalScore = list.reduce((sum, e) => sum + e.score, 0);
    const totalComments = list.reduce((sum, e) => sum + e.comments, 0);
    const latestTime = list.reduce((max, e) => (e.time > max ? e.time : max), primary.time);
    if (latestTime > until) until = latestTime;
    totalItems += list.length;
    allGroups.push({
      key, normalizedUrl: primary.normalizedUrl, domain: primary.domain, primary,
      items: list, duplicateCount: list.length - 1, authors, totalScore, totalComments, latestTime,
    });
  }
  allGroups.sort(compareGroups);
  return { since, until, totalItems, duplicateCount: totalItems - allGroups.length, groups: allGroups.slice(0, limit), allGroups };
}

import { domain, type Item } from "./hn.ts";
import { viewURL } from "./navigation.ts";

const DEFAULT_TYPES = new Set(["story", "job", "poll"]);
const TRACKING_PARAMS = new Set(["fbclid", "gclid", "mc_cid", "mc_eid", "igshid", "ref", "ref_src", "source"]);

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

export function buildCatchUp(items: readonly Item[], options: CatchUpOptions): CatchUpSummary {
  const since = Number.isFinite(options.since) ? Math.max(0, options.since) : 0;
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
    if (!Number.isFinite(item.time) || item.time <= since || !allowed.has(item.type)) continue;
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

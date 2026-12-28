import type { FindProfile } from "./find.ts";

export const DAILY_MATCH_LIMIT = 3;
const DAY_MS = 86_400_000;

const COMPLEMENTARY_ROLES: Record<FindProfile["role"], readonly FindProfile["role"][]> = {
  Founder: ["Investor", "Builder"],
  Investor: ["Founder", "Builder"],
  Builder: ["Founder", "Investor"],
};

export type DailyMatch = {
  profile: FindProfile;
  topics: string[];
  stages: string[];
  complementary: boolean;
  reason: string;
};

const normalizeName = (value: string) => value.trim().replace(/^@/, "").toLowerCase();

function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function utcDayNumber(date: Date | string | number): number {
  let ms: number;
  if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const [year, month, day] = date.split("-").map(Number);
    ms = Date.UTC(year, month - 1, day);
  } else if (date instanceof Date) {
    ms = date.getTime();
  } else if (typeof date === "number") {
    ms = date;
  } else {
    ms = Date.parse(date);
  }
  return Number.isFinite(ms) ? Math.floor(ms / DAY_MS) : 0;
}

export function utcDayKey(date: Date | string | number = new Date()): string {
  return new Date(utcDayNumber(date) * DAY_MS).toISOString().slice(0, 10);
}

function intersect(source: readonly string[], target: ReadonlySet<string>): string[] {
  const seen = new Set<string>();
  const shared: string[] = [];
  for (const item of source) {
    if (target.has(item) && !seen.has(item)) {
      seen.add(item);
      shared.push(item);
    }
  }
  return shared;
}

function formatReason(topics: string[], stages: string[]): string {
  const parts = [topics.join(", ")];
  if (stages.length) parts.push(stages.join(", "));
  return `Shared ${parts.join(" · ")}`;
}

function compareUsers(a: DailyMatch, b: DailyMatch): number {
  const x = a.profile.username.toLowerCase();
  const y = b.profile.username.toLowerCase();
  if (x !== y) return x < y ? -1 : 1;
  return a.profile.username < b.profile.username ? -1 : a.profile.username > b.profile.username ? 1 : 0;
}

function rotatePick(items: DailyMatch[], day: number, baseOffset: number, count: number): DailyMatch[] {
  const len = items.length;
  if (!len || count <= 0) return [];
  const sorted = [...items].sort(compareUsers);
  const take = Math.min(count, len);
  const shift = ((day % len) * (take % len)) % len;
  const start = (((baseOffset % len) + shift) % len + len) % len;
  const picked: DailyMatch[] = [];
  for (let i = 0; i < take; i++) picked.push(sorted[(start + i) % len]);
  return picked;
}

/** Deterministic daily Find introductions with actual overlap reasons and no invented scores. */
export function getDailyMatches(
  mine: FindProfile | null | undefined,
  profiles: readonly FindProfile[],
  excluded: Iterable<string> = [],
  date: Date | string | number = new Date(),
  limit = DAILY_MATCH_LIMIT,
): DailyMatch[] {
  if (!mine || !profiles.length || limit <= 0) return [];
  const self = normalizeName(mine.username);
  const blocked = new Set<string>([self]);
  for (const name of excluded) {
    const key = normalizeName(name);
    if (key) blocked.add(key);
  }
  const myTopics = new Set(mine.topics);
  const myStages = new Set(mine.stages);
  const complementaryRoles = COMPLEMENTARY_ROLES[mine.role];
  const seen = new Set<string>();
  const complementary: DailyMatch[] = [];
  const peers: DailyMatch[] = [];

  for (const profile of profiles) {
    const key = normalizeName(profile.username);
    if (!key || blocked.has(key) || seen.has(key)) continue;
    seen.add(key);
    const topics = intersect(profile.topics, myTopics);
    if (!topics.length) continue;
    const stages = myStages.size && profile.stages.length ? intersect(profile.stages, myStages) : [];
    if (myStages.size && profile.stages.length && !stages.length) continue;
    const isComplementary = complementaryRoles.includes(profile.role);
    const match: DailyMatch = { profile, topics, stages, complementary: isComplementary, reason: formatReason(topics, stages) };
    (isComplementary ? complementary : peers).push(match);
  }

  const day = utcDayNumber(date);
  const offset = fnv1a(self);
  const primary = rotatePick(complementary, day, offset, limit);
  if (primary.length >= limit) return primary;
  return [...primary, ...rotatePick(peers, day, offset, limit - primary.length)];
}

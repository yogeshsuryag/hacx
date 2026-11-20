// For You ranking. Pure and deterministic: `now` and `seed` are parameters.
//
// quality  q = sqrt(raw / max(raw in pool)),  raw = (max(P-1,0) + C_W·min(C, 2P+10) + 1) / (ageH + 2)^GRAVITY
// personal m = clamp(1 + TOPIC_BLEND·ta + DOMAIN_BLEND·da, M_MIN, M_MAX) · (opened ? OPENED_FACTOR : 1)
//          ta = Σ topicWeight·affinity / Σ topicWeight,  da = affinity of the domain (0 if unknown)
// score    s = q · m          (cold start: s = q)
// order    greedy by s with a diversity rule (≤ MAX_TOPIC_RUN same primary topic in a row,
//          never the same domain twice in a row), and each slot has an EXPLORATION chance
//          (seeded) of taking the best-quality story outside the person's top topics.
import type { Item } from "../hn.ts";
import { domainOf, primaryTopic, topicsFor } from "./classify.ts";
import type { AffinityProfile } from "./signals.ts";

export const GRAVITY = 1.8;
export const COMMENT_WEIGHT = 0.5;
export const TOPIC_BLEND = 1.5;
export const DOMAIN_BLEND = 0.7;
export const M_MIN = 0.15;
export const M_MAX = 3;
export const OPENED_FACTOR = 0.6;
export const EXPLORATION = 0.15;
export const MAX_TOPIC_RUN = 2;
/** Fewer learned events than this and no followed topics = cold start. */
export const COLD_START_EVENTS = 5;
/** Candidate pool rules. */
export const MAX_CANDIDATE_AGE_H = 72;
export const STALE_LOW_SCORE_H = 2;
export const STALE_LOW_SCORE_POINTS = 3;
/** Affinity needed before a reason label names it. */
export const REASON_THRESHOLD = 0.3;
/** How many top-affinity topics exploration avoids. */
export const EXPLORE_AVOID_TOPICS = 3;

export type RankOptions = {
  /** epoch ms */
  now: number;
  /** any integer; same seed + same input = same order */
  seed: number;
  exploration?: number;
  maxTopicRun?: number;
};
export type RankedItem = {
  item: Item;
  score: number;
  quality: number;
  topic: string;
  domain: string;
  reason?: string;
  explore?: boolean;
};
export type CandidateSource = { items: Item[]; /** Top/Best: HN already curated them, so older stories are allowed */ evergreen?: boolean };

/** mulberry32: tiny seeded PRNG in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function ageHours(item: Pick<Item, "time">, now: number): number {
  return Math.max(0, (now / 1000 - item.time) / 3600);
}

/** HN-style gravity with a small comment-activity term; unnormalised. */
export function rawQuality(item: Pick<Item, "score" | "descendants" | "time">, now: number): number {
  const points = Math.max(0, item.score ?? 0);
  const comments = Math.min(Math.max(0, item.descendants ?? 0), 2 * points + 10);
  return (Math.max(points - 1, 0) + COMMENT_WEIGHT * comments + 1) / Math.pow(ageHours(item, now) + 2, GRAVITY);
}

/**
 * Merge live sources (top, new, best, show, ask): dedupe by id (first wins),
 * drop dead/deleted/non-stories, stories older than MAX_CANDIDATE_AGE_H unless
 * from an evergreen source, and low-score stories older than STALE_LOW_SCORE_H.
 */
export function mergeCandidates(sources: CandidateSource[], now: number): Item[] {
  const seen = new Set<number>(), out: Item[] = [];
  for (const source of sources) for (const item of source.items) {
    if (!item || seen.has(item.id) || item.dead || item.deleted || !item.title) continue;
    if (item.type !== "story" && item.type !== "poll") continue;
    const age = ageHours(item, now);
    if (!source.evergreen && age > MAX_CANDIDATE_AGE_H) continue;
    if ((item.score ?? 0) < STALE_LOW_SCORE_POINTS && age > STALE_LOW_SCORE_H) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

export function isColdStart(profile: AffinityProfile): boolean {
  return profile.followed.length === 0 && profile.eventCount < COLD_START_EVENTS;
}

export function topicAffinity(item: Pick<Item, "type" | "title" | "url">, profile: AffinityProfile): number {
  const scores = topicsFor(item);
  const total = scores.reduce((sum, t) => sum + t.weight, 0);
  return scores.reduce((sum, t) => sum + t.weight * (profile.topics[t.topic] ?? 0), 0) / total;
}

function reasonFor(entry: RankedItem, profile: AffinityProfile, cold: boolean): string | undefined {
  if (entry.explore) return "Something different";
  if (cold) return undefined;
  if (profile.followed.includes(entry.topic)) return `Because you follow ${entry.topic}`;
  if ((profile.topics[entry.topic] ?? 0) >= REASON_THRESHOLD) return `Because you read ${entry.topic} stories`;
  if (entry.domain && (profile.domains[entry.domain] ?? 0) >= REASON_THRESHOLD) return `Because you read ${entry.domain}`;
  return undefined;
}

/** Ranks the whole candidate list. Hidden ("Not interested") items are removed. */
export function rankForYou(candidates: Item[], profile: AffinityProfile, options: RankOptions): RankedItem[] {
  const { now, seed, exploration = EXPLORATION, maxTopicRun = MAX_TOPIC_RUN } = options;
  const cold = isColdStart(profile);
  const pool = candidates.filter(item => !profile.hidden.has(item.id));
  const raws = pool.map(item => rawQuality(item, now));
  const maxRaw = Math.max(1e-12, ...raws);
  const scored: RankedItem[] = pool.map((item, index) => {
    const quality = Math.sqrt(raws[index] / maxRaw);
    const topic = primaryTopic(item), domain = domainOf(item.url);
    let m = 1;
    if (!cold) {
      const da = domain ? profile.domains[domain] ?? 0 : 0;
      m = Math.min(M_MAX, Math.max(M_MIN, 1 + TOPIC_BLEND * topicAffinity(item, profile) + DOMAIN_BLEND * da));
      if (profile.opened.has(item.id)) m *= OPENED_FACTOR;
    }
    return { item, score: quality * m, quality, topic, domain };
  });
  // Stable: score desc, then candidate order (HN's own top order first).
  const order = new Map(pool.map((item, index) => [item.id, index]));
  const byScore = (a: RankedItem, b: RankedItem) => b.score - a.score || order.get(a.item.id)! - order.get(b.item.id)!;
  const remaining = [...scored].sort(byScore);
  const topTopics = Object.entries(profile.topics)
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, EXPLORE_AVOID_TOPICS)
    .map(([topic]) => topic);
  const random = seededRandom(seed);
  const out: RankedItem[] = [];
  const fits = (entry: RankedItem) => {
    const last = out[out.length - 1];
    if (last && entry.domain && entry.domain === last.domain) return false;
    if (out.length >= maxTopicRun && out.slice(-maxTopicRun).every(e => e.topic === entry.topic)) return false;
    return true;
  };
  while (remaining.length) {
    let pick = -1, explore = false;
    if (!cold && topTopics.length && random() < exploration) {
      let best = -1;
      remaining.forEach((entry, index) => {
        if (topTopics.includes(entry.topic) || !fits(entry)) return;
        if (best < 0 || entry.quality > remaining[best].quality) best = index;
      });
      if (best >= 0) { pick = best; explore = true; }
    }
    if (pick < 0) pick = remaining.findIndex(fits);
    if (pick < 0) pick = 0;
    const [entry] = remaining.splice(pick, 1);
    if (explore) entry.explore = true;
    entry.reason = reasonFor(entry, profile, cold);
    out.push(entry);
  }
  return out;
}

/** Hour-stable seed so a page reload within the hour keeps the same order. */
export function hourSeed(now: number): number {
  return Math.floor(now / 3_600_000);
}

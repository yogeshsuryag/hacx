// For You ranking. Pure and deterministic: `now` and `seed` are parameters.
//
// quality  q = sqrt(raw / max(raw in pool)),  raw = (max(P-1,0) + C_W·min(C, 2P+10) + 1) / (ageH + 2)^GRAVITY
// personal m = clamp(1 + TOPIC_BLEND·ta + DOMAIN_BLEND·da, M_MIN, M_MAX) · (opened ? OPENED_FACTOR : 1)
//          ta = Σ topicWeight·affinity / Σ topicWeight,  da = affinity of the domain (0 if unknown)
// score    s = q · m          (cold start: s = q)
// order    greedy by effective score (personalized feeds apply conservative repeat decay
//          for prior appearances of the same domain, author, and primary topic) with tiered
//          diversity rules (spacing domains and authors across a recent window, ≤ MAX_TOPIC_RUN
//          same primary topic in a row, never repeating domain/author adjacently when alternatives
//          exist), and each slot has an EXPLORATION chance (seeded) of taking the best-quality
//          story outside the person's top topics.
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
/** Minimum gap (prior slots) before repeating a domain or author when alternatives exist. */
export const DOMAIN_GAP = 3;
export const AUTHOR_GAP = 3;
/** Conservative multiplicative repeat decay per prior appearance in personalized feeds. */
export const DOMAIN_REPEAT_DECAY = 0.82;
export const AUTHOR_REPEAT_DECAY = 0.85;
export const TOPIC_REPEAT_DECAY = 0.96;
/** Floor so cumulative repeat decay (per signal or combined source) never suppresses high-signal stories completely. */
export const MIN_REPEAT_FACTOR = 0.45;
export const MIN_TOPIC_REPEAT_FACTOR = 0.75;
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
  domainGap?: number;
  authorGap?: number;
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

/** Multiplicative decay for repeated appearances, bounded below by `floor`. */
export function repeatFactor(priorCount: number, decay: number, floor = MIN_REPEAT_FACTOR): number {
  if (priorCount <= 0) return 1;
  return Math.max(floor, Math.pow(decay, priorCount));
}

function authorOf(item: Pick<Item, "by">): string {
  return typeof item.by === "string" ? item.by.trim().toLowerCase() : "";
}

/** Ranks the whole candidate list. Hidden ("Not interested") items are removed. */
export function rankForYou(candidates: Item[], profile: AffinityProfile, options: RankOptions): RankedItem[] {
  const { now, seed, exploration = EXPLORATION } = options;
  const intOpt = (value: number | undefined, fallback: number, min: number): number =>
    value !== undefined && Number.isFinite(value) ? Math.max(min, Math.floor(value)) : fallback;
  const maxTopicRun = intOpt(options.maxTopicRun, MAX_TOPIC_RUN, 1);
  const domainGap = intOpt(options.domainGap, DOMAIN_GAP, 0);
  const authorGap = intOpt(options.authorGap, AUTHOR_GAP, 0);
  const cold = isColdStart(profile);
  const pool = candidates.filter(item => !profile.hidden.has(item.id));
  const raws = pool.map(item => rawQuality(item, now));
  let maxRaw = 1e-12;
  for (const raw of raws) if (raw > maxRaw) maxRaw = raw;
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
  const authorById = new Map(pool.map(item => [item.id, authorOf(item)]));
  const byScore = (a: RankedItem, b: RankedItem) => b.score - a.score || order.get(a.item.id)! - order.get(b.item.id)!;
  const remaining = [...scored].sort(byScore);
  const topTopics = Object.entries(profile.topics)
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, EXPLORE_AVOID_TOPICS)
    .map(([topic]) => topic);
  const random = seededRandom(seed);
  const domainCounts = new Map<string, number>();
  const authorCounts = new Map<string, number>();
  const topicCounts = new Map<string, number>();
  const out: RankedItem[] = [];
  const outDomains: string[] = [];
  const outAuthors: string[] = [];

  const sourceRepeatFactor = (entry: RankedItem): number => {
    const author = authorById.get(entry.item.id) || "";
    const df = entry.domain ? repeatFactor(domainCounts.get(entry.domain) ?? 0, DOMAIN_REPEAT_DECAY) : 1;
    const af = author ? repeatFactor(authorCounts.get(author) ?? 0, AUTHOR_REPEAT_DECAY) : 1;
    return Math.max(MIN_REPEAT_FACTOR, df * af);
  };
  const effectiveScore = (entry: RankedItem): number => {
    if (cold) return entry.score;
    const tf = repeatFactor(topicCounts.get(entry.topic) ?? 0, TOPIC_REPEAT_DECAY, MIN_TOPIC_REPEAT_FACTOR);
    return entry.score * sourceRepeatFactor(entry) * tf;
  };
  const exploreQuality = (entry: RankedItem): number => entry.quality * sourceRepeatFactor(entry);

  const hasRecent = (values: string[], target: string, window: number): boolean => {
    if (!target || window <= 0) return false;
    const start = Math.max(0, values.length - window);
    for (let i = start; i < values.length; i++) if (values[i] === target) return true;
    return false;
  };
  const exceedsTopicRun = (topic: string): boolean => {
    if (out.length < maxTopicRun) return false;
    for (let i = out.length - maxTopicRun; i < out.length; i++) if (out[i].topic !== topic) return false;
    return true;
  };
  const satisfiesTier = (entry: RankedItem, tier: 0 | 1 | 2 | 3 | 4 | 5): boolean => {
    const author = authorById.get(entry.item.id) || "";
    const last = out[out.length - 1];
    const lastAuthor = outAuthors[outAuthors.length - 1] || "";
    const adjDomain = Boolean(last && entry.domain && entry.domain === last.domain);
    const adjAuthor = Boolean(lastAuthor && author && author === lastAuthor);
    if (tier === 0 || tier === 1) {
      const spaced = !adjDomain && !adjAuthor &&
        !hasRecent(outDomains, entry.domain, domainGap) &&
        !hasRecent(outAuthors, author, authorGap);
      return tier === 0 ? spaced && !exceedsTopicRun(entry.topic) : spaced;
    }
    if (tier === 2) return !adjDomain && !adjAuthor && !exceedsTopicRun(entry.topic);
    if (tier === 3) return !adjDomain && !adjAuthor;
    if (tier === 4) return !adjDomain;
    return true;
  };
  const pickBest = (predicate: (entry: RankedItem) => boolean, valueOf: (entry: RankedItem) => number): number => {
    let best = -1;
    let bestValue = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const entry = remaining[i];
      if (!predicate(entry)) continue;
      const value = valueOf(entry);
      if (best < 0 || value > bestValue || (value === bestValue && order.get(entry.item.id)! < order.get(remaining[best].item.id)!)) {
        best = i;
        bestValue = value;
      }
    }
    return best;
  };

  while (remaining.length) {
    let pick = -1;
    let explore = false;
    if (!cold && topTopics.length && random() < exploration) {
      for (const tier of [0, 2] as const) {
        pick = pickBest(
          entry => !topTopics.includes(entry.topic) && satisfiesTier(entry, tier),
          exploreQuality,
        );
        if (pick >= 0) { explore = true; break; }
      }
    }
    if (pick < 0) {
      for (const tier of [0, 1, 2, 3, 4, 5] as const) {
        pick = pickBest(entry => satisfiesTier(entry, tier), effectiveScore);
        if (pick >= 0) break;
      }
    }
    const [entry] = remaining.splice(pick, 1);
    const author = authorById.get(entry.item.id) || "";
    if (entry.domain) domainCounts.set(entry.domain, (domainCounts.get(entry.domain) ?? 0) + 1);
    if (author) authorCounts.set(author, (authorCounts.get(author) ?? 0) + 1);
    topicCounts.set(entry.topic, (topicCounts.get(entry.topic) ?? 0) + 1);
    if (explore) entry.explore = true;
    entry.reason = reasonFor(entry, profile, cold);
    out.push(entry);
    outDomains.push(entry.domain);
    outAuthors.push(author);
  }
  return out;
}

/** Hour-stable seed so a page reload within the hour keeps the same order. */
export function hourSeed(now: number): number {
  return Math.floor(now / 3_600_000);
}

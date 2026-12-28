import { requestInFlight } from "./request-inflight.ts";

export type HNItemType = "job" | "story" | "comment" | "poll" | "pollopt";
export type Item = {
  id: number;
  type: string;
  by?: string;
  title?: string;
  text?: string;
  url?: string;
  time: number;
  score?: number;
  descendants?: number;
  kids?: number[];
  parent?: number;
  deleted?: boolean;
  dead?: boolean;
  parts?: number[];
  poll?: number;
};
/** Official Firebase HN user object; `submitted`, `about`, and `delay` may be omitted. */
export type HNUser = {
  id: string;
  created: number;
  karma: number;
  about?: string;
  submitted?: number[];
  delay?: number;
};
/** Official Algolia HN Search API hit; absent fields are commonly returned as null. */
export type AlgoliaHit = {
  objectID: string;
  created_at?: string;
  created_at_i?: number | null;
  title?: string | null;
  url?: string | null;
  author?: string | null;
  points?: number | null;
  story_text?: string | null;
  comment_text?: string | null;
  num_comments?: number | null;
  story_id?: number | null;
  story_title?: string | null;
  story_url?: string | null;
  parent_id?: number | null;
  _tags?: string[];
};
export type AlgoliaHitRecord = Record<string, unknown>;
export type AlgoliaSearchResponse<THit = AlgoliaHitRecord> = {
  hits: THit[];
  nbHits: number;
  nbPages: number;
  page?: number;
  hitsPerPage?: number;
};
/** Response shapes for GET /api/hn actions. */
export type FeedPageResponse = { items: Item[]; more: boolean; pages: number };
export type SearchResponse = { items: Item[]; pages: number; total: number };
export type FollowingResponse = { items: Item[]; more: boolean };
export type UserResponse = { user: HNUser; items: Item[]; more: boolean };
export type ItemResponse = { item: Item; comments: Item[]; loaded: number };
export type BriefItemResponse = { item: Item };
export type ChildrenResponse = { items: Item[] };

export function parseAlgoliaObjectId(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}
function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
const HN_ITEM_TYPES = new Set<HNItemType>([
  "job",
  "story",
  "comment",
  "poll",
  "pollopt",
]);
function isHNItemType(value: unknown): value is HNItemType {
  return typeof value === "string" && HN_ITEM_TYPES.has(value as HNItemType);
}
function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === "string";
}
function isOptionalBoolean(value: unknown): boolean {
  return value === undefined || typeof value === "boolean";
}
function isOptionalFiniteNumber(value: unknown): boolean {
  return value === undefined || (typeof value === "number" && Number.isFinite(value));
}
function isOptionalPositiveId(value: unknown): boolean {
  return value === undefined || isPositiveSafeInteger(value);
}
function isOptionalPositiveIdArray(value: unknown): boolean {
  return value === undefined || (Array.isArray(value) && value.every(isPositiveSafeInteger));
}
function isHNItem(data: unknown, expectedId: number): data is Item {
  if (!data || typeof data !== "object") return false;
  const value = data as Record<string, unknown>;
  return (
    isPositiveSafeInteger(value.id) &&
    value.id === expectedId &&
    isHNItemType(value.type) &&
    typeof value.time === "number" &&
    Number.isFinite(value.time) &&
    isOptionalString(value.by) &&
    isOptionalString(value.title) &&
    isOptionalString(value.text) &&
    isOptionalString(value.url) &&
    isOptionalFiniteNumber(value.score) &&
    isOptionalFiniteNumber(value.descendants) &&
    isOptionalPositiveIdArray(value.kids) &&
    isOptionalPositiveId(value.parent) &&
    isOptionalBoolean(value.deleted) &&
    isOptionalBoolean(value.dead) &&
    isOptionalPositiveIdArray(value.parts) &&
    isOptionalPositiveId(value.poll)
  );
}
export function isAlgoliaSearchResponse(data: unknown): data is AlgoliaSearchResponse {
  if (!data || typeof data !== "object") return false;
  const value = data as Record<string, unknown>;
  return (
    Array.isArray(value.hits) &&
    isNonNegativeSafeInteger(value.nbHits) &&
    isNonNegativeSafeInteger(value.nbPages) &&
    (value.page === undefined || isNonNegativeSafeInteger(value.page)) &&
    (value.hitsPerPage === undefined || isNonNegativeSafeInteger(value.hitsPerPage))
  );
}
export function isHNUser(data: unknown): data is HNUser {
  if (!data || typeof data !== "object") return false;
  const value = data as Record<string, unknown>;
  return (
    typeof value.id === "string" &&
    value.id.length > 0 &&
    typeof value.created === "number" &&
    Number.isFinite(value.created) &&
    typeof value.karma === "number" &&
    Number.isFinite(value.karma) &&
    isOptionalString(value.about) &&
    isOptionalPositiveIdArray(value.submitted) &&
    (value.delay === undefined || isNonNegativeSafeInteger(value.delay))
  );
}
export const topics = [
  "AI & ML",
  "Programming",
  "Startups",
  "Science",
  "Design",
  "Open source",
  "Security",
  "Hardware",
];
export const topicQuery: Record<string, string> = {
  "AI & ML": "AI",
  Programming: "programming",
  Startups: "startup",
  Science: "science",
  Design: "design",
  "Open source": "open source",
  Security: "security",
  Hardware: "hardware",
};
export function safeUrl(value?: string) {
  try {
    const u = new URL(value || "");
    return ["https:", "http:"].includes(u.protocol) ? u.href : undefined;
  } catch {
    return undefined;
  }
}
export function domain(value?: string) {
  try {
    return new URL(value || "").hostname.replace(/^www\./, "");
  } catch {
    return "news.ycombinator.com";
  }
}
export function plain(value = "") {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}
// `local` false = stable UTC date (SSR and first client render); true = viewer's timezone.
export function age(time: number, now = Date.now(), local = false) {
  const s = Math.max(0, now / 1000 - time);
  return s < 60
    ? "now"
    : s < 3600
      ? `${Math.floor(s / 60)}m`
      : s < 86400
        ? `${Math.floor(s / 3600)}h`
        : s < 604800
          ? `${Math.floor(s / 86400)}d`
          : new Date(time * 1000).toLocaleDateString("en", {
              month: "short",
              day: "numeric",
              ...(local ? {} : { timeZone: "UTC" }),
              ...(s > 31536000 ? { year: "numeric" } : {}),
            });
}
export function category(item: Item) {
  const t = `${item.title} ${item.url}`.toLowerCase();
  if (/\b(ai|llm|gpt|model|neural|machine learning|claude|anthropic)\b/.test(t))
    return "AI & ML";
  if (/security|hack|vulnerab|encrypt|password/.test(t)) return "Security";
  if (/github|open.source/.test(t)) return "Open source";
  if (/startup|founder|funding|business/.test(t)) return "Startups";
  if (/physics|science|space|quantum|biology|research/.test(t))
    return "Science";
  if (/design|css|font|typograph|interface/.test(t)) return "Design";
  if (/chip|hardware|cpu|gpu|raspberry|silicon/.test(t)) return "Hardware";
  return "Programming";
}
const cache = new Map<string, { expires: number; data: unknown; version: number }>();
let cacheVersion = 0;

// Local journey tests may redirect public HN reads to a loopback-only fixture.
export function hnFixtureUrl(url: string, fixture: string | undefined, development: boolean): string {
  if (!development || !fixture) return url;
  const source = new URL(url);
  const target = new URL(fixture);
  if (target.hostname !== "127.0.0.1" && target.hostname !== "localhost" && target.hostname !== "[::1]") {
    throw new Error("HN fixture URL must use loopback.");
  }
  target.pathname = source.pathname;
  target.search = source.search;
  return target.toString();
}
let runtimeFixtureUrl: string | undefined;
export function configureHnFixture(fixture: string | undefined, development: boolean) {
  runtimeFixtureUrl = development ? fixture : undefined;
}
/**
 * Loopback fixture base for dev-only article stand-ins (e.g. the in-app
 * browser's frame check). Undefined in production builds and dev runs that do
 * not explicitly configure an e2e fixture.
 */
export function devFixtureBase(): string | undefined {
  return import.meta.env?.DEV === true ? runtimeFixtureUrl : undefined;
}
function hnUrl(url: string): string {
  return hnFixtureUrl(url, runtimeFixtureUrl, import.meta.env?.DEV === true);
}
function retryDelay(response: Response) {
  const value = response.headers.get("Retry-After");
  if (!value) return 100;
  const seconds = Number(value);
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
  return Math.max(0, Math.min(2000, Number.isFinite(delay) ? delay : 100));
}
/** Drop one cached upstream response (e.g. after we change it on Hacker News). */
export function forgetUpstream(url: string) {
  cache.delete(url);
}
export async function upstream<T>(
  url: string,
  ttl = 60000,
  fresh = false,
): Promise<T> {
  const inFlight = requestInFlight().upstream;
  const hit = cache.get(url);
  if (!fresh && hit && hit.expires > Date.now()) return hit.data as T;
  if (inFlight.has(url)) {
    if (!fresh) return inFlight.get(url) as Promise<T>;
    await inFlight.get(url)?.catch(() => {});
    if (inFlight.has(url)) return inFlight.get(url) as Promise<T>;
  }
  const version = ++cacheVersion;
  const task = (async () => {
    let failure = new Error(
      "Hacker News is temporarily unavailable. Try again.",
    );
    for (let attempt = 0; attempt < 2; attempt++) {
      let response: Response;
      try {
        response = await fetch(hnUrl(url), {
          signal: AbortSignal.timeout(15000),
          headers: { "User-Agent": "Hacx/1.0 (user-directed Hacker News client)" },
          ...(fresh ? { cache: "no-store" } : {}),
        });
      } catch {
        if (attempt === 0) { await new Promise((resolve) => setTimeout(resolve, 100)); continue; }
        break;
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        failure = new Error(
          `Hacker News is unavailable (${response.status}). Please try again.`,
        );
        if (response.status < 500 && response.status !== 429) throw failure;
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, [429, 503].includes(response.status) ? retryDelay(response) : 100));
        continue;
      }
      let data: unknown;
      try {
        data = await response.json();
      } catch {
        continue;
      }
      if ((cache.get(url)?.version ?? 0) <= version) {
        if (cache.size >= 1000) cache.delete(cache.keys().next().value!);
        cache.set(url, { data, expires: Date.now() + ttl, version });
      }
      return data as T;
    }
    if (!fresh && hit && hit.expires > Date.now() - 600000) return hit.data as T;
    throw failure;
  })().finally(() => { if (inFlight.get(url) === task) inFlight.delete(url); });
  inFlight.set(url, task);
  return task;
}
function normalizeHNItem(data: unknown, expectedId: number): Item | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const value = data as Record<string, unknown>;
  if (value.time !== undefined) return isHNItem(value, expectedId) ? value : null;
  if (value.deleted !== true && value.dead !== true) return null;
  const candidate = { ...value, time: 0 };
  return isHNItem(candidate, expectedId) ? candidate : null;
}
export async function getItem(id: number, fresh = false): Promise<Item | null> {
  if (!isPositiveSafeInteger(id)) return null;
  const url = `https://hacker-news.firebaseio.com/v0/item/${id}.json`;
  const data = await upstream<unknown>(url, 60000, fresh);
  if (data === null) return null;
  const item = normalizeHNItem(data, id);
  if (!item) {
    forgetUpstream(url);
    throw new Error("Hacker News is temporarily unavailable. Try again.");
  }
  return item;
}
export type ThreadNode = { item: Item; children: ThreadNode[]; more?: string };
export type ThreadTree = { item: Item; children: ThreadNode[]; more?: string };

// Keep worst-case retries below the endpoint's 50 upstream-request budget.
// Replies at one depth are requested together; the next depth still waits,
// because it needs those kids. The take/cursor rules match the sequential walk.
export async function getThread(id: number, fresh = false): Promise<ThreadTree | null> {
  const item = await getItem(id, fresh);
  if (!item) return null;
  const root: ThreadTree = { item, children: [] };
  const queue: { node: ThreadNode | ThreadTree; depth: number }[] = [{ node: root, depth: 0 }];
  let fetched = 0;
  while (queue.length && fetched < 23) {
    const batch = queue.splice(0, queue.length);
    const plans: { node: ThreadNode | ThreadTree; depth: number; selected: number[]; next: number; total: number }[] = [];
    for (const { node, depth } of batch) {
      const ids = node.item.kids || [];
      if (!ids.length) continue;
      if (depth >= 3) {
        node.more = `thread:${node.item.id}:0`;
        continue;
      }
      const offset = Number(node.more?.split(":")[2]) || 0;
      const take = Math.min(ids.length - offset, depth === 0 ? 6 : depth === 1 ? 2 : 1, 23 - fetched);
      if (take <= 0) continue;
      const selected = ids.slice(offset, offset + take);
      fetched += selected.length;
      plans.push({ node, depth, selected, next: offset + selected.length, total: ids.length });
      if (fetched >= 23) break;
    }
    const loaded = await Promise.all(plans.map((plan) => getItems(plan.selected, fresh, { includeDeletedComments: true })));
    for (let i = 0; i < plans.length; i++) {
      const plan = plans[i];
      const comments = loaded[i];
      plan.node.children.push(...comments.map(comment => ({ item: comment, children: [] })));
      for (const child of plan.node.children.slice(-comments.length)) queue.push({ node: child, depth: plan.depth + 1 });
      plan.node.more = plan.next < plan.total ? `thread:${plan.node.item.id}:${plan.next}` : undefined;
    }
    if (fetched >= 23) {
      for (const pending of queue) {
        const rest = pending.node.item.kids || [];
        if (rest.length) pending.node.more = `thread:${pending.node.item.id}:0`;
      }
    }
  }
  return root;
}

export async function continueThread(cursor: string, fresh = false): Promise<ThreadTree | null> {
  const match = /^thread:(\d{1,16}):(\d{1,8})$/.exec(cursor);
  if (!match) return null;
  const parentId = Number(match[1]), offset = Number(match[2]);
  if (!Number.isSafeInteger(parentId) || parentId < 1 || !Number.isSafeInteger(offset) || offset > 1000000) return null;
  const parent = await getItem(parentId, fresh);
  if (!parent) return null;
  const root: ThreadTree = { item: parent, children: [] };
  const ids = (parent.kids || []).slice(offset, offset + 23);
  const comments = await getItems(ids, fresh, { includeDeletedComments: true });
  root.children = comments.map(item => ({ item, children: [] }));
  const next = offset + ids.length;
  root.more = next < (parent.kids || []).length ? `thread:${parent.id}:${next}` : undefined;
  return root;
}

export async function getItems(ids: number[], fresh = false, options: { includeDeletedComments?: boolean } = {}) {
  if (!ids.length) return [];
  // Respect Workers' 6-simultaneous-connection cap without fixed chunk barriers
  // so one slow item never stalls the remaining items in a page.
  const loaded: (Item | null)[] = new Array(ids.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < ids.length) {
      const index = cursor++;
      loaded[index] = await getItem(ids[index], fresh);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, ids.length) }, worker));
  return loaded.filter((x): x is Item => Boolean(x && !x.dead && (!x.deleted || (options.includeDeletedComments && x.type === "comment"))));
}

export function fromSearchHit(h: AlgoliaHitRecord): Item {
  const id = parseAlgoliaObjectId(h.objectID) ?? NaN;
  const time = typeof h.created_at_i === "number" && Number.isFinite(h.created_at_i)
    ? h.created_at_i
    : NaN;
  const text = h.comment_text || h.story_text;
  return {
    id,
    type: typeof h.comment_text === "string" ? "comment" : "story",
    by: typeof h.author === "string" ? h.author : undefined,
    title:
      typeof h.title === "string"
        ? h.title
        : typeof h.story_title === "string"
          ? h.story_title
          : undefined,
    text: typeof text === "string" ? text : undefined,
    url: typeof h.url === "string" ? h.url : undefined,
    time,
    score: typeof h.points === "number" ? h.points : undefined,
    descendants:
      typeof h.num_comments === "number" ? h.num_comments : undefined,
    parent: typeof h.parent_id === "number" ? h.parent_id : undefined,
  };
}
export async function frontPage() {
  const [data, ids] = await Promise.all([
    upstream<AlgoliaSearchResponse | null>(
      `https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=50`,
      30000,
    ),
    upstream<number[] | null>(
      "https://hacker-news.firebaseio.com/v0/topstories.json",
      30000,
    ),
  ]);
  const hits = isAlgoliaSearchResponse(data) ? data.hits : [];
  const list = Array.isArray(ids) ? ids : [];
  const indexed = new Map(
    hits
      .map(fromSearchHit)
      .filter((item) => Number.isSafeInteger(item.id) && item.id > 0 && Number.isFinite(item.time))
      .map((item) => [item.id, item]),
  );
  return list
    .slice(0, 24)
    .map((id) => indexed.get(id))
    .filter((item): item is Item => Boolean(item));
}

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
export function age(time: number, now = Date.now()) {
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
              timeZone: "UTC",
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
const cache = new Map<string, { expires: number; data: unknown }>();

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
function hnUrl(url: string): string {
  return hnFixtureUrl(url, runtimeFixtureUrl, import.meta.env?.DEV === true);
}
const inFlight = new Map<string, Promise<unknown>>();
export async function upstream<T>(
  url: string,
  ttl = 60000,
  fresh = false,
): Promise<T> {
  const hit = cache.get(url);
  if (!fresh && hit && hit.expires > Date.now()) return hit.data as T;
  if (inFlight.has(url)) {
    if (!fresh) return inFlight.get(url) as Promise<T>;
    await inFlight.get(url)?.catch(() => {});
    if (inFlight.has(url)) return inFlight.get(url) as Promise<T>;
  }
  const task = (async () => {
    let failure = new Error(
      "Hacker News is temporarily unavailable. Try again.",
    );
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, 100));
      let response: Response;
      try {
        response = await fetch(hnUrl(url), {
          signal: AbortSignal.timeout(15000),
          ...(fresh ? { cache: "no-store" } : {}),
        });
      } catch {
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel().catch(()=>{});
        failure = new Error(
          `Hacker News is unavailable (${response.status}). Please try again.`,
        );
        if (response.status < 500 && response.status !== 429) throw failure;
        continue;
      }
      let data: unknown;
      try {
        data = await response.json();
      } catch {
        continue;
      }
      if (cache.size >= 1000) cache.delete(cache.keys().next().value!);
      cache.set(url, { data, expires: Date.now() + ttl });
      return data as T;
    }
    if (!fresh && hit && hit.expires > Date.now() - 600000) return hit.data as T;
    throw failure;
  })().finally(() => inFlight.delete(url));
  inFlight.set(url, task);
  return task;
}
export const getItem = (id: number, fresh = false) =>
  upstream<Item | null>(
    `https://hacker-news.firebaseio.com/v0/item/${id}.json`,
    60000,
    fresh,
  );
export async function getItems(ids: number[], fresh = false, options: { includeDeletedComments?: boolean } = {}) {
  const result: Item[] = [];
  for (let i = 0; i < ids.length; i += 6) {
    const chunk = await Promise.all(
      ids.slice(i, i + 6).map((id) => getItem(id, fresh)),
    );
    result.push(
      ...chunk.filter((x): x is Item => Boolean(x && !x.dead && (!x.deleted || (options.includeDeletedComments && x.type === "comment")))),
    );
  }
  return result;
}

export function fromSearchHit(h: Record<string, unknown>): Item {
  const text = h.comment_text || h.story_text;
  return {
    id: Number(h.objectID),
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
    time: Number(h.created_at_i),
    score: typeof h.points === "number" ? h.points : undefined,
    descendants:
      typeof h.num_comments === "number" ? h.num_comments : undefined,
    parent: typeof h.parent_id === "number" ? h.parent_id : undefined,
  };
}
export async function frontPage() {
  const [data, ids] = await Promise.all([
    upstream<{ hits: Record<string, unknown>[] }>(
      `https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=50`,
      30000,
    ),
    upstream<number[]>(
      "https://hacker-news.firebaseio.com/v0/topstories.json",
      30000,
    ),
  ]);
  const indexed = new Map(
    data.hits.map(fromSearchHit).map((item) => [item.id, item]),
  );
  return ids
    .slice(0, 24)
    .map((id) => indexed.get(id))
    .filter((item): item is Item => Boolean(item));
}

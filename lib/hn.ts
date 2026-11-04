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
export function age(time: number) {
  const s = Math.max(0, Date.now() / 1000 - time);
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
export async function upstream<T>(url: string, ttl = 60000): Promise<T> {
  const hit = cache.get(url);
  if (hit && hit.expires > Date.now()) return hit.data as T;
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok)
    throw new Error(
      `Hacker News is unavailable (${r.status}). Please try again.`,
    );
  const data = await r.json();
  if (cache.size > 1000) cache.clear();
  cache.set(url, { data, expires: Date.now() + ttl });
  return data as T;
}
export const getItem = (id: number) =>
  upstream<Item | null>(
    `https://hacker-news.firebaseio.com/v0/item/${id}.json`,
  );
export async function getItems(ids: number[]) {
  const result: Item[] = [];
  for (let i = 0; i < ids.length; i += 6) {
    const chunk = await Promise.all(ids.slice(i, i + 6).map(getItem));
    result.push(
      ...chunk.filter((x): x is Item => Boolean(x && !x.deleted && !x.dead)),
    );
  }
  return result;
}

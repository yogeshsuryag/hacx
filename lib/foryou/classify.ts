// For You topic classifier. Pure and deterministic: no Date, no storage.
// The taxonomy is the existing Explore/onboarding topic list in lib/hn.ts.
import { topics as TOPICS, type Item } from "../hn.ts";

export type Topic = (typeof TOPICS)[number];
export type TopicScore = { topic: string; weight: number };
export type StoryKind = "story" | "show" | "ask" | "job" | "other";

/** Title keyword rules. A match adds TITLE_WEIGHT to the topic. */
export const KEYWORDS: Record<string, RegExp> = {
  "AI & ML": /\b(ai|a\.i\.|llms?|gpt-?\d*|chatgpt|openai|anthropic|claude|gemini|llama|mistral|deepseek|transformers?|neural|machine learning|deep learning|diffusion|inference|fine-?tun\w*|embeddings?|rag|agents?|agentic|copilot|prompt\w*)\b/i,
  Security: /\b(security|vulnerab\w*|exploit\w*|cve-\d+|malware|ransomware|phishing|breach\w*|hack(?:ed|ers?)?|backdoor|zero-?day|encrypt\w*|tls|ssh|password\w*|privacy|surveillance|sandbox\w*|xss|csrf|rce)\b/i,
  "Open source": /\b(open[- ]source\w*|oss|foss|gpl|mit licen[cs]e|apache licen[cs]e|github|gitlab|maintainers?|forks?|self-?host\w*)\b/i,
  Startups: /\b(startups?|founders?|funding|raised?|seed round|series [a-d]|vcs?|venture|y ?combinator|acquir\w*|acquisition|ipo|layoffs?|revenue|saas|pricing|business|bootstrap\w*)\b/i,
  Science: /\b(science|scientists?|physics|quantum|biology|chemistry|astronom\w*|space|nasa|esa|spacex|telescope|genom\w*|dna|neuro\w*|climate|research(?:ers)?|study finds|math\w*|theorem|fusion)\b/i,
  Design: /\b(design\w*|ux|ui|css|fonts?|typograph\w*|interface\w*|figma|accessibility|a11y|animation\w*|colou?rs?|layout)\b/i,
  Hardware: /\b(chips?|hardware|cpus?|gpus?|risc-?v|arm64|x86|raspberry pi|arduino|fpga|silicon|semiconductor\w*|tsmc|nvidia|intel|amd|keyboards?|laptops?|batter(?:y|ies)|3d print\w*|pcb)\b/i,
  Programming: /\b(programming|programmers?|code|coding|compil\w*|rust|golang|python|javascript|typescript|java|kotlin|swift|c\+\+|haskell|ocaml|elixir|zig|lisp|sql|postgres\w*|sqlite|database\w*|api|framework|kernel|linux|unix|git|debug\w*|refactor\w*|web ?assembly|wasm|react|algorithms?|software)\b/i,
};

/** Domain map (registrable host without "www."). Each entry adds DOMAIN_WEIGHT per topic. */
export const DOMAINS: Record<string, string[]> = {
  "github.com": ["Open source", "Programming"],
  "gitlab.com": ["Open source", "Programming"],
  "codeberg.org": ["Open source", "Programming"],
  "sourceforge.net": ["Open source"],
  "arxiv.org": ["AI & ML", "Science"],
  "openai.com": ["AI & ML"],
  "anthropic.com": ["AI & ML"],
  "huggingface.co": ["AI & ML"],
  "deepmind.google": ["AI & ML"],
  "simonwillison.net": ["AI & ML", "Programming"],
  "nature.com": ["Science"],
  "science.org": ["Science"],
  "quantamagazine.org": ["Science"],
  "phys.org": ["Science"],
  "nasa.gov": ["Science"],
  "newscientist.com": ["Science"],
  "scientificamerican.com": ["Science"],
  "krebsonsecurity.com": ["Security"],
  "bleepingcomputer.com": ["Security"],
  "schneier.com": ["Security"],
  "therecord.media": ["Security"],
  "techcrunch.com": ["Startups"],
  "ycombinator.com": ["Startups"],
  "paulgraham.com": ["Startups"],
  "stratechery.com": ["Startups"],
  "anandtech.com": ["Hardware"],
  "tomshardware.com": ["Hardware"],
  "servethehome.com": ["Hardware"],
  "hackaday.com": ["Hardware"],
  "chipsandcheese.com": ["Hardware"],
  "smashingmagazine.com": ["Design"],
  "figma.com": ["Design"],
  "css-tricks.com": ["Design", "Programming"],
  "rust-lang.org": ["Programming"],
  "go.dev": ["Programming"],
  "python.org": ["Programming"],
  "developer.mozilla.org": ["Programming"],
  "lwn.net": ["Programming", "Open source"],
  "stackoverflow.blog": ["Programming"],
};

export const TITLE_WEIGHT = 1;
export const DOMAIN_WEIGHT = 0.8;
export const SHOW_HN_BONUS = 0.4; // Programming (and Open source when on a forge)
/** Weight given to the fallback topic when nothing matched. */
export const FALLBACK_WEIGHT = 0.25;
export const FALLBACK_TOPIC = "Programming";

/** Host without "www." and port; "" for text posts or bad URLs. */
export function domainOf(url?: string): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Domain map lookup that also matches subdomains (blog.github.com -> github.com). */
function domainTopics(domain: string): string[] {
  for (let host = domain; host.includes("."); host = host.slice(host.indexOf(".") + 1)) {
    if (DOMAINS[host]) return DOMAINS[host];
  }
  return [];
}

export function kindOf(item: Pick<Item, "type" | "title">): StoryKind {
  if (item.type === "job") return "job";
  if (item.type !== "story" && item.type !== "poll") return "other";
  const title = item.title || "";
  if (/^show hn\b/i.test(title)) return "show";
  if (/^ask hn\b/i.test(title)) return "ask";
  return "story";
}

/**
 * Multi-label topics, strongest first, weights normalised so the top one is 1.
 * Never empty: unmatched stories get FALLBACK_TOPIC at FALLBACK_WEIGHT.
 */
export function topicsFor(item: Pick<Item, "type" | "title" | "url">): TopicScore[] {
  const title = (item.title || "").replace(/^(show|ask|tell) hn:?\s*/i, "");
  const domain = domainOf(item.url);
  const raw = new Map<string, number>();
  const add = (topic: string, weight: number) => raw.set(topic, (raw.get(topic) || 0) + weight);
  for (const topic of TOPICS) if (KEYWORDS[topic]?.test(title)) add(topic, TITLE_WEIGHT);
  for (const topic of domainTopics(domain)) add(topic, DOMAIN_WEIGHT);
  // A path like github.com/x/y also says "open source" even if the title does not.
  if (kindOf(item) === "show") {
    add("Programming", SHOW_HN_BONUS);
    if (domainTopics(domain).includes("Open source")) add("Open source", SHOW_HN_BONUS);
  }
  if (!raw.size) return [{ topic: FALLBACK_TOPIC, weight: FALLBACK_WEIGHT }];
  const max = Math.max(...raw.values());
  // Stable order: weight desc, then taxonomy order.
  return [...raw.entries()]
    .map(([topic, weight]) => ({ topic, weight: Math.round((weight / max) * 1000) / 1000 }))
    .sort((a, b) => b.weight - a.weight || TOPICS.indexOf(a.topic) - TOPICS.indexOf(b.topic));
}

export function primaryTopic(item: Pick<Item, "type" | "title" | "url">): string {
  return topicsFor(item)[0].topic;
}

/** topicsFor without the fallback: [] when nothing matched. */
export function matchedTopics(item: Pick<Item, "type" | "title" | "url">): TopicScore[] {
  const scores = topicsFor(item);
  return scores.length === 1 && scores[0].weight === FALLBACK_WEIGHT && scores[0].topic === FALLBACK_TOPIC && !KEYWORDS[FALLBACK_TOPIC].test(item.title || "") ? [] : scores;
}

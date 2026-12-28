export const FIND_ROLES = ["Founder", "Investor", "Builder"] as const;
export const FIND_TOPICS = ["AI", "Developer tools", "SaaS", "Infrastructure", "Security", "Fintech", "Health", "Climate", "Consumer", "Hardware", "Open source", "Design", "Other"] as const;
export const FIND_STAGES = ["Idea", "Pre-seed", "Seed", "Series A", "Growth", "Bootstrapped"] as const;

export const FIND_LINK_MAX_LENGTH = 300;
export const FIND_LINK_FIELDS = ["githubUrl", "portfolioUrl", "productUrl"] as const;
export type FindLinkField = (typeof FIND_LINK_FIELDS)[number];
const GITHUB_SEGMENT = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const ENCODED_SLASH = /%2f|%5c/i;
const clearedLinks = new WeakMap<FindProfile, Set<FindLinkField>>();

/** Link fields explicitly cleared (empty string, whitespace, or null) during validation. */
export function getClearedFindLinks(profile: FindProfile): ReadonlySet<FindLinkField> | undefined {
  return clearedLinks.get(profile);
}

export type FindLinkKind = "github" | "portfolio" | "product" | "website";
export type FindLink = { kind: FindLinkKind; label: string; href: string; display: string };

export type FindProfile = {
  username: string;
  role: "Founder" | "Investor" | "Builder";
  company: string;
  headline: string;
  lookingFor: string;
  topics: string[];
  stages: string[];
  location: string;
  url: string;
  githubUrl?: string;
  portfolioUrl?: string;
  productUrl?: string;
  updated: number;
};

export class FindError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function validFindUsername(value: unknown): value is string {
  return typeof value === "string" && /^[\w-]{1,32}$/.test(value);
}

function field(value: unknown, label: string, limit: number, required = false): string {
  if (value == null && !required) return "";
  if (typeof value !== "string") throw new FindError(`Enter a valid ${label.toLowerCase()}.`);
  const result = value.trim();
  if ((required && !result) || result.length > limit)
    throw new FindError(`${label} must be ${required ? `1–${limit}` : `at most ${limit}`} characters.`);
  return result;
}

function selection(value: unknown, choices: readonly string[], label: string, min: number): string[] {
  if (
    !Array.isArray(value) ||
    value.length < min ||
    value.length > 4 ||
    value.some((item) => typeof item !== "string" || !choices.includes(item)) ||
    new Set(value).size !== value.length
  )
    throw new FindError(`Select ${min ? "1–4" : "up to 4"} ${label}.`);
  return value;
}

function parseHttpUrl(raw: string): URL | null {
  if (!raw || raw.length > FIND_LINK_MAX_LENGTH || CONTROL_CHARS.test(raw)) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password)
    return null;
  return parsed;
}

function isPrivateIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function parsePublicHttpUrl(raw: string): URL | null {
  const parsed = parseHttpUrl(raw);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (!host.includes(".") || host.startsWith("[") || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || isPrivateIpv4(host))
    return null;
  return parsed;
}

function parseGithubUrl(raw: string): URL | null {
  const parsed = parseHttpUrl(raw);
  if (!parsed || parsed.protocol !== "https:" || parsed.port || ENCODED_SLASH.test(parsed.pathname)) return null;
  const host = parsed.hostname.toLowerCase();
  if (host !== "github.com" && host !== "www.github.com") return null;
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (!parts.length || !GITHUB_SEGMENT.test(parts[0])) return null;
  return parsed;
}

function linkDedupKey(parsed: URL): string {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const path = parsed.pathname.replace(/\/+$/, "") || "/";
  return `${parsed.protocol}//${host}${parsed.port ? `:${parsed.port}` : ""}${path}${parsed.search}${parsed.hash}`;
}

function optionalUrl(value: unknown, label: string, parse: (raw: string) => URL | null, message: string): string {
  const raw = field(value, label, FIND_LINK_MAX_LENGTH);
  if (!raw) return "";
  if (!parse(raw)) throw new FindError(message);
  return raw;
}

/** Extract safe, deduplicated public links for rendering on a Find listing. */
export function getFindLinks(
  profile: Pick<FindProfile, "url" | "githubUrl" | "portfolioUrl" | "productUrl">,
): FindLink[] {
  const specs: { kind: FindLinkKind; label: string; value?: string; parse: (raw: string) => URL | null }[] = [
    { kind: "github", label: "GitHub", value: profile.githubUrl, parse: parseGithubUrl },
    { kind: "portfolio", label: "Portfolio", value: profile.portfolioUrl, parse: parsePublicHttpUrl },
    { kind: "product", label: "Shipped product", value: profile.productUrl, parse: parsePublicHttpUrl },
    { kind: "website", label: "Website", value: profile.url, parse: parseHttpUrl },
  ];
  const seen = new Set<string>();
  const links: FindLink[] = [];
  for (const spec of specs) {
    const raw = typeof spec.value === "string" ? spec.value.trim() : "";
    const parsed = raw ? spec.parse(raw) : null;
    if (!parsed) continue;
    const key = linkDedupKey(parsed);
    if (seen.has(key)) continue;
    seen.add(key);
    const href = spec.kind === "github"
      ? `https://github.com${parsed.pathname}${parsed.search}${parsed.hash}`
      : parsed.href;
    const display = spec.kind === "github"
      ? parsed.pathname.split("/").filter(Boolean).slice(0, 2).join("/")
      : parsed.hostname.replace(/^www\./, "");
    links.push({ kind: spec.kind, label: spec.label, href, display });
  }
  return links;
}

/** Validate only user-entered fields; the server supplies identity and timestamp. */
export function validateFindProfile(input: unknown, username: string, updated = Date.now()): FindProfile {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new FindError("Enter your listing details.");
  const value = input as Record<string, unknown>;
  if (typeof value.role !== "string" || !FIND_ROLES.includes(value.role as FindProfile["role"]))
    throw new FindError("Select a role.");
  const url = optionalUrl(value.url, "URL", parseHttpUrl, "Enter a valid http or https URL.");
  const cleared = new Set<FindLinkField>();
  const optionalLink = (key: FindLinkField, label: string, parse: (raw: string) => URL | null, message: string) => {
    const raw = value[key];
    if (raw === undefined) return "";
    if (raw === null) {
      cleared.add(key);
      return "";
    }
    const result = optionalUrl(raw, label, parse, message);
    if (!result) cleared.add(key);
    return result;
  };
  const githubUrl = optionalLink("githubUrl", "GitHub URL", parseGithubUrl, "Enter a valid https://github.com/ URL.");
  const portfolioUrl = optionalLink("portfolioUrl", "Portfolio URL", parsePublicHttpUrl, "Enter a valid public http or https portfolio URL.");
  const productUrl = optionalLink("productUrl", "Shipped product URL", parsePublicHttpUrl, "Enter a valid public http or https shipped product URL.");
  const profile: FindProfile = {
    username,
    updated,
    role: value.role as FindProfile["role"],
    company: field(value.company, "Company", 64),
    headline: field(value.headline, "Headline", 160, true),
    lookingFor: field(value.lookingFor, "Looking for", 120, true),
    topics: selection(value.topics, FIND_TOPICS, "topics", 1),
    stages: selection(value.stages ?? [], FIND_STAGES, "stages", 0),
    location: field(value.location, "Location", 64),
    url,
    ...(githubUrl ? { githubUrl } : {}),
    ...(portfolioUrl ? { portfolioUrl } : {}),
    ...(productUrl ? { productUrl } : {}),
  };
  if (cleared.size) clearedLinks.set(profile, cleared);
  return profile;
}

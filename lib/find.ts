export const FIND_ROLES = ["Founder", "Investor", "Builder"] as const;
export const FIND_TOPICS = ["AI", "Developer tools", "SaaS", "Infrastructure", "Security", "Fintech", "Health", "Climate", "Consumer", "Hardware", "Open source", "Design", "Other"] as const;
export const FIND_STAGES = ["Idea", "Pre-seed", "Seed", "Series A", "Growth", "Bootstrapped"] as const;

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

/** Validate only user-entered fields; the server supplies identity and timestamp. */
export function validateFindProfile(input: unknown, username: string, updated = Date.now()): FindProfile {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new FindError("Enter your listing details.");
  const value = input as Record<string, unknown>;
  if (typeof value.role !== "string" || !FIND_ROLES.includes(value.role as FindProfile["role"]))
    throw new FindError("Select a role.");
  const url = field(value.url, "URL", 300);
  if (url) {
    try {
      const parsed = new URL(url);
      if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password)
        throw new Error();
    } catch {
      throw new FindError("Enter a valid http or https URL.");
    }
  }
  return {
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
  };
}

/** Public profile fields: normalization and validation (pure, shared by API, UI and tests). */
export const PROFILE_TAGS = ["open_to_collab", "hiring", "cofounder"] as const;
export type ProfileTag = (typeof PROFILE_TAGS)[number];
export const PROFILE_TAG_LABELS: Record<ProfileTag, string> = {
  open_to_collab: "Open to collab",
  hiring: "Hiring",
  cofounder: "Looking for a cofounder",
};
export const PROFILE_LIMITS = { displayName: 40, bio: 160, building: 80, website: 200 } as const;

export type PublicProfile = {
  is_hacx: boolean;
  display_name: string;
  bio: string;
  building: string;
  tags: ProfileTag[];
  x: string;
  github: string;
  linkedin: string;
  phone: string;
  email: string;
  website: string;
  avatar_v: number;
  banner_v: number;
};
export type ProfileInput = Omit<PublicProfile, "is_hacx" | "avatar_v" | "banner_v">;

export const emptyProfile: PublicProfile = {
  is_hacx: false, display_name: "", bio: "", building: "", tags: [], x: "", github: "", linkedin: "", email: "", phone: "", website: "", avatar_v: 0, banner_v: 0,
};

/** Strip control characters and angle brackets, collapse whitespace. Output is always rendered as text. */
export function cleanText(value: unknown, max: number, label: string): string {
  if (value == null || value === "") return "";
  if (typeof value !== "string") throw new Error(`${label} must be text.`);
  const text = value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029<>]/g, " ").replace(/\s+/g, " ").trim();
  if (text.length > max) throw new Error(`${label} must be ${max} characters or fewer.`);
  return text;
}

function handle(value: unknown, label: string, hosts: string[], pattern: RegExp): string {
  if (value == null || value === "") return "";
  if (typeof value !== "string") throw new Error(`${label} must be text.`);
  let v = value.trim();
  if (!v) return "";
  if (/^(https?:\/\/)?[^/\s@]+\.[^/\s]+\//i.test(v) || /^(https?:\/\/)?[^/\s@]+\.[a-z]{2,}$/i.test(v)) {
    let url: URL;
    try { url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`); } catch { throw new Error(`${label} link is not valid.`); }
    const host = url.hostname.toLowerCase().replace(/^(www|mobile)\./, "");
    if (!hosts.includes(host)) throw new Error(`${label} link must be on ${hosts.join(" or ")}.`);
    v = url.pathname.split("/").filter(Boolean)[0] || "";
  }
  v = v.replace(/^@/, "");
  if (!pattern.test(v)) throw new Error(`${label} handle is not valid.`);
  return v;
}

export const normalizeX = (value: unknown) => handle(value, "X", ["x.com", "twitter.com"], /^[A-Za-z0-9_]{1,15}$/);
export const normalizeGithub = (value: unknown) =>
  handle(value, "GitHub", ["github.com"], /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/);

/** Loose E.164-ish: optional leading +, 7-15 digits; spaces, dashes, dots and brackets are stripped. */
export function normalizePhone(value: unknown): string {
  if (value == null || value === "") return "";
  if (typeof value !== "string") throw new Error("Phone must be text.");
  const raw = value.trim();
  if (!raw) return "";
  if (!/^\+?[\d\s().-]+$/.test(raw)) throw new Error("Phone number is not valid.");
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) throw new Error("Phone number must have 7 to 15 digits.");
  return `${raw.startsWith("+") ? "+" : ""}${digits}`;
}

/** Accepts a slug, in/<slug>, or a linkedin.com URL. Stores just the slug. */
export function normalizeLinkedin(value: unknown): string {
  if (value == null || value === "") return "";
  if (typeof value !== "string") throw new Error("LinkedIn must be text.");
  let v = value.trim();
  if (!v) return "";
  if (/linkedin\.com/i.test(v)) {
    let url: URL;
    try { url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`); } catch { throw new Error("LinkedIn link is not valid."); }
    const host = url.hostname.toLowerCase();
    if (host !== "linkedin.com" && !host.endsWith(".linkedin.com")) throw new Error("LinkedIn link must be on linkedin.com.");
    v = url.pathname;
  }
  const m = v.match(/^\/?in\/([^/?#]+)\/?$/i);
  const slug = m ? m[1] : v;
  if (!/^[A-Za-z0-9_-]{3,100}$/.test(slug)) throw new Error("LinkedIn profile is not valid. Use linkedin.com/in/your-name.");
  return slug;
}

export function normalizeEmail(value: unknown): string {
  if (value == null || value === "") return "";
  if (typeof value !== "string") throw new Error("Email must be text.");
  const v = value.trim();
  if (!v) return "";
  if (v.length > 100 || !/^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(v)) throw new Error("Email is not valid.");
  const at = v.lastIndexOf("@");
  return `${v.slice(0, at)}@${v.slice(at + 1).toLowerCase()}`;
}

/** https only. A bare domain gets https:// prepended. Credentials and non-http(s) schemes are rejected. */
export function normalizeWebsite(value: unknown): string {
  if (value == null || value === "") return "";
  if (typeof value !== "string") throw new Error("Website must be text.");
  const raw = value.trim();
  if (!raw) return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https:\/\//i.test(raw)) throw new Error("Website must start with https://.");
  let url: URL;
  try { url = new URL(/^https:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { throw new Error("Website link is not valid."); }
  if (url.protocol !== "https:" || url.username || url.password || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname))
    throw new Error("Website must be a valid https:// link.");
  const out = `https://${url.hostname.toLowerCase()}${url.port ? `:${url.port}` : ""}${url.pathname === "/" ? "" : url.pathname}${url.search}`;
  if (out.length > PROFILE_LIMITS.website) throw new Error(`Website must be ${PROFILE_LIMITS.website} characters or fewer.`);
  return out;
}

export function normalizeTags(value: unknown): ProfileTag[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error("Tags are invalid.");
  if (value.some((tag) => !PROFILE_TAGS.includes(tag as ProfileTag))) throw new Error("Tags are invalid.");
  return PROFILE_TAGS.filter((tag) => value.includes(tag));
}

export function normalizeProfileInput(input: unknown): ProfileInput {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid profile.");
  const b = input as Record<string, unknown>;
  return {
    display_name: cleanText(b.display_name, PROFILE_LIMITS.displayName, "Name"),
    bio: cleanText(b.bio, PROFILE_LIMITS.bio, "Bio"),
    building: cleanText(b.building, PROFILE_LIMITS.building, "What I’m building"),
    tags: normalizeTags(b.tags),
    x: normalizeX(b.x),
    github: normalizeGithub(b.github),
    linkedin: normalizeLinkedin(b.linkedin),
    email: normalizeEmail(b.email),
    phone: normalizePhone(b.phone),
    website: normalizeWebsite(b.website),
  };
}

type Row = {
  display_name?: string; bio?: string; building?: string; tags?: string;
  x_handle?: string; github_handle?: string; linkedin_handle?: string;
  email?: string; phone?: string; website?: string;
  avatar_v?: number | null; banner_v?: number | null;
} | null | undefined;

/** Public shape for a profiles row. Never includes preferences. */
export function publicProfile(row: Row): PublicProfile {
  if (!row) return { ...emptyProfile };
  const tags = (row.tags || "").split(",");
  return {
    is_hacx: true,
    display_name: row.display_name || "",
    bio: row.bio || "",
    building: row.building || "",
    tags: PROFILE_TAGS.filter((tag) => tags.includes(tag)),
    x: row.x_handle || "",
    github: row.github_handle || "",
    linkedin: row.linkedin_handle || "",
    email: row.email || "",
    phone: row.phone || "",
    website: row.website || "",
    avatar_v: row.avatar_v || 0,
    banner_v: row.banner_v || 0,
  };
}

export const websiteLabel = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };

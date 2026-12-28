import { FindError, validFindUsername } from "./find.ts";

export const SIGNAL_INTENTIONS = ["raising", "hiring", "co-founder", "design partners"] as const;
export type SignalIntention = (typeof SIGNAL_INTENTIONS)[number];
export const SIGNAL_LABELS: Record<SignalIntention, string> = {
  raising: "Raising",
  hiring: "Hiring",
  "co-founder": "Co-founder",
  "design partners": "Design partners",
};
export const SIGNAL_TTLS = [1, 7, 14, 30] as const;
export const MAX_SIGNAL_TTL_DAYS = 30;
export const MAX_OPEN_HOURS = 64;
const DAY_MS = 86_400_000;
const SHORTLIST_LIMIT = 100;
const D1_PARAM_LIMIT = 99; // Reserve one bound parameter for `now`.
const DISALLOWED_CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const INVISIBLE_OR_SPACE = /[\s\u00ad\u034f\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]+/g;

export type FindSignal = {
  username: string;
  intentions: SignalIntention[];
  openHours: string;
  expiresAt: number;
  updated: number;
};

type SignalRow = {
  username: string;
  intentions: string;
  open_hours: string;
  expires_at: number;
  updated: number;
};

function toSignal(row: SignalRow): FindSignal | null {
  let intentions: SignalIntention[] = [];
  try {
    const parsed = JSON.parse(row.intentions);
    if (Array.isArray(parsed))
      intentions = [...new Set(parsed.filter((v): v is SignalIntention => typeof v === "string" && SIGNAL_INTENTIONS.includes(v as SignalIntention)))];
  } catch { /* Treat malformed stored JSON as empty. */ }
  const openHours = typeof row.open_hours === "string" ? row.open_hours : "";
  if (!intentions.length && !openHours) return null;
  return { username: row.username, intentions, openHours, expiresAt: row.expires_at, updated: row.updated };
}

/** Validate user-supplied signal fields; server supplies identity, updated and expiresAt. */
export function validateFindSignal(input: unknown, username: string, now = Date.now()): FindSignal {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new FindError("Enter your signal details.");
  const value = input as Record<string, unknown>;
  const rawIntentions = value.intentions ?? [];
  if (
    !Array.isArray(rawIntentions) || rawIntentions.length > SIGNAL_INTENTIONS.length ||
    rawIntentions.some((v) => typeof v !== "string" || !SIGNAL_INTENTIONS.includes(v as SignalIntention)) ||
    new Set(rawIntentions).size !== rawIntentions.length
  ) throw new FindError("Select valid intentions.");
  const rawHours = value.openHours ?? "";
  if (typeof rawHours !== "string") throw new FindError("Enter valid open hours.");
  if (DISALLOWED_CONTROL.test(rawHours)) throw new FindError("Open hours must be a single line.");
  const normalized = rawHours.normalize("NFC").trim().replace(/\s+/g, " ");
  const openHours = normalized.replace(INVISIBLE_OR_SPACE, "") ? normalized : "";
  if (Array.from(openHours).length > MAX_OPEN_HOURS)
    throw new FindError(`Open hours must be at most ${MAX_OPEN_HOURS} characters.`);
  if (!rawIntentions.length && !openHours) throw new FindError("Choose an intention or add open hours.");
  const ttlDays = value.ttlDays ?? 7;
  if (typeof ttlDays !== "number" || !Number.isInteger(ttlDays) || ttlDays < 1 || ttlDays > MAX_SIGNAL_TTL_DAYS)
    throw new FindError(`Expiry must be 1–${MAX_SIGNAL_TTL_DAYS} days.`);
  return { username, intentions: [...rawIntentions] as SignalIntention[], openHours, expiresAt: now + ttlDays * DAY_MS, updated: now };
}

export function formatSignalExpiry(expiresAt: number, now = Date.now()): string {
  const remaining = expiresAt - now;
  if (remaining <= 0) return "";
  const hours = Math.ceil(remaining / 3_600_000);
  return hours < 24 ? `${hours}h left` : `${Math.ceil(hours / 24)}d left`;
}

/** Batch-read active, non-expired signals for opted-in Find listings. */
export async function readActiveSignals(
  db: D1Database,
  usernames: readonly string[],
  now = Date.now(),
): Promise<Map<string, FindSignal>> {
  const unique = [...new Set(usernames.filter((name) => validFindUsername(name)))];
  const map = new Map<string, FindSignal>();
  for (let i = 0; i < unique.length; i += D1_PARAM_LIMIT) {
    const chunk = unique.slice(i, i + D1_PARAM_LIMIT);
    const res = await db.prepare(
      `SELECT s.username, s.intentions, s.open_hours, s.expires_at, s.updated FROM find_signals s
       JOIN find_profiles p ON p.username = s.username
       WHERE s.username IN (${chunk.map(() => "?").join(",")}) AND s.expires_at > ?`,
    ).bind(...chunk, now).all<SignalRow>();
    for (const row of res.results) {
      const signal = toSignal(row);
      if (signal) map.set(signal.username, signal);
    }
  }
  return map;
}

/** Public reads: returns only active, non-expired signals for opted-in Find listings. */
export async function readFindSignals(db: D1Database, params: URLSearchParams, now = Date.now()) {
  if (params.has("user")) {
    const username = params.get("user");
    if (!validFindUsername(username)) throw new FindError("Enter a valid username.");
    const signals = await readActiveSignals(db, [username], now);
    return { signal: signals.get(username) ?? null };
  }
  if (params.has("users")) {
    const raw = params.get("users") ?? "";
    const parts = raw.split(",");
    if (raw.length > SHORTLIST_LIMIT * 33 || parts.length > SHORTLIST_LIMIT)
      throw new FindError(`Enter up to ${SHORTLIST_LIMIT} usernames.`);
    const usernames = [...new Set(parts.map((n) => n.trim()))];
    if (!usernames.length || usernames.some((n) => !validFindUsername(n)))
      throw new FindError("Enter valid usernames.");
    const signals = await readActiveSignals(db, usernames, now);
    return { signals: [...signals.values()] };
  }
  throw new FindError("Enter a valid username.");
}

/** Owner-only writes; caller must pass the verified session username. */
export async function writeFindSignal(db: D1Database, owner: string, body: Record<string, unknown>, now = Date.now()) {
  if (!validFindUsername(owner) || body.owner !== owner)
    throw new FindError("Your account changed. Reload Hacx.", 401);
  if (body.action === "clear") {
    await db.batch([
      db.prepare("DELETE FROM find_signals WHERE username = ?").bind(owner),
      db.prepare("DELETE FROM find_signals WHERE expires_at <= ?").bind(now),
    ]);
    return { signal: null };
  }
  if (body.action !== "set") throw new FindError("Invalid action.");
  const listed = await db.prepare("SELECT 1 AS ok FROM find_profiles WHERE username = ?").bind(owner).first();
  if (!listed) throw new FindError("Publish a Find listing first.", 403);
  const signal = validateFindSignal(body.signal, owner, now);
  await db.batch([
    db.prepare("DELETE FROM find_signals WHERE expires_at <= ?").bind(now),
    db.prepare(
      `INSERT INTO find_signals (username, intentions, open_hours, expires_at, updated) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(username) DO UPDATE SET intentions=excluded.intentions, open_hours=excluded.open_hours,
       expires_at=excluded.expires_at, updated=excluded.updated`,
    ).bind(signal.username, JSON.stringify(signal.intentions), signal.openHours, signal.expiresAt, signal.updated),
  ]);
  return { signal };
}

import { deleteFind, findMany, findOne, listFind, putFind, type FindFilters } from "../db/find.ts";
import {
  FIND_ROLES,
  FIND_STAGES,
  FIND_TOPICS,
  FindError,
  type FindProfile,
  validFindUsername,
  validateFindProfile,
} from "./find.ts";
import { SIGNAL_INTENTIONS, readActiveSignals, type FindSignal } from "./find-signals.ts";

export type FindProfileWithSignal = FindProfile & { signal?: FindSignal };

export const FIND_SHORTLIST_LIMIT = 100;
const MAX_QUERY = 100;
const MAX_PAGE = 1000;

type FindRequest =
  | { kind: "one"; username: string }
  | { kind: "many"; usernames: string[] }
  | { kind: "list"; filters: FindFilters };

function choice(value: string | null, choices: readonly string[], label: string) {
  const selected = (value ?? "").trim();
  if (selected && !choices.includes(selected)) throw new FindError(`Select a valid ${label}.`, 400);
  return selected;
}

export function parseFindQuery(params: URLSearchParams): FindRequest {
  if (params.has("user")) {
    const username = params.get("user");
    if (!validFindUsername(username)) throw new FindError("Enter a valid username.", 400);
    return { kind: "one", username };
  }
  if (params.has("users")) {
    const raw = params.get("users") ?? "";
    const parts = raw.split(",");
    if (raw.length > FIND_SHORTLIST_LIMIT * 33 || parts.length > FIND_SHORTLIST_LIMIT)
      throw new FindError(`Enter up to ${FIND_SHORTLIST_LIMIT} usernames.`, 400);
    const usernames = [...new Set(parts.map((name) => name.trim()))];
    if (!usernames.length || usernames.some((name) => !validFindUsername(name)))
      throw new FindError("Enter valid usernames.", 400);
    return { kind: "many", usernames };
  }
  const match = params.get("match");
  if (match !== null && !validFindUsername(match)) throw new FindError("Enter a valid username.");
  const q = (params.get("q") ?? "").trim();
  if (q.length > MAX_QUERY) throw new FindError(`Search must be at most ${MAX_QUERY} characters.`, 400);
  const rawPage = params.get("page");
  let page = 0;
  if (rawPage) {
    if (!/^\d{1,4}$/.test(rawPage) || Number(rawPage) > MAX_PAGE)
      throw new FindError("Enter a valid page.", 400);
    page = Number(rawPage);
  }
  const intent = choice(params.get("intent"), SIGNAL_INTENTIONS, "intent");
  return {
    kind: "list",
    filters: {
      ...(match ? { match } : {}),
      role: choice(params.get("role"), FIND_ROLES, "role"),
      topic: choice(params.get("topic"), FIND_TOPICS, "topic"),
      stage: choice(params.get("stage"), FIND_STAGES, "stage"),
      ...(intent ? { intent } : {}),
      q,
      page,
    },
  };
}

async function attachSignals(db: D1Database, profiles: FindProfile[], now: number): Promise<FindProfileWithSignal[]> {
  if (!profiles.length) return [];
  const signals = await readActiveSignals(db, profiles.map((p) => p.username), now);
  return profiles.map(p => signals.has(p.username) ? { ...p, signal: signals.get(p.username) } : p);
}

/** Public reads: one profile, a shortlist, or a filtered page of the directory. */
export async function readFind(db: D1Database, params: URLSearchParams, now = Date.now()) {
  const request = parseFindQuery(params);
  if (request.kind === "one") {
    const profile = await findOne(db, request.username);
    if (!profile) return { profile: null };
    const [withSignal] = await attachSignals(db, [profile], now);
    return { profile: withSignal };
  }
  if (request.kind === "many") {
    return { profiles: await attachSignals(db, await findMany(db, request.usernames), now), more: false };
  }
  const page = await listFind(db, request.filters, now);
  return { profiles: await attachSignals(db, page.profiles, now), more: page.more };
}

/** Owner-only writes; the route supplies the verified session username. */
export async function writeFind(db: D1Database, owner: string, body: Record<string, unknown>) {
  if (!validFindUsername(owner) || body.owner !== owner)
    throw new FindError("Your account changed. Reload Hacx.", 401);
  if (body.action === "remove") {
    await deleteFind(db, owner);
    return { profile: null };
  }
  if (body.action !== "publish") throw new FindError("Invalid action.", 400);
  const profile = validateFindProfile(body.profile, owner);
  await putFind(db, profile);
  return { profile };
}

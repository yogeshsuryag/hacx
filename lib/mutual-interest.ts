import { validFindUsername } from "./find.ts";

export const DAILY_INTEREST_LIMIT = 20;
export const ACTIVE_INTEREST_LIMIT = 50;
const DAY_MS = 86_400_000;

export type InterestEntry = { peer: string; mutual: boolean; created: number };
export type InterestStatus = { peer: string; interested: boolean; mutual: boolean };

export class MutualInterestError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

const blockedSql = (a: string, b: string) =>
  `(EXISTS (SELECT 1 FROM connection_blocks cb WHERE (cb.owner = ${a} AND cb.peer = ${b}) OR (cb.owner = ${b} AND cb.peer = ${a}))
   OR EXISTS (SELECT 1 FROM note_blocks nb WHERE (nb.owner = ${a} AND nb.peer = ${b}) OR (nb.owner = ${b} AND nb.peer = ${a})))`;

const mutualExpr = `CASE WHEN EXISTS (SELECT 1 FROM find_profiles mp WHERE mp.username = i.owner)
  AND EXISTS (SELECT 1 FROM find_profiles pp WHERE pp.username = i.peer)
  AND EXISTS (SELECT 1 FROM find_interests rev WHERE rev.owner = i.peer AND rev.peer = i.owner)
  AND NOT ${blockedSql("i.owner", "i.peer")}
  THEN 1 ELSE 0 END`;

const unable = () => new MutualInterestError("Unable to save interest.", 409);
const needsListing = () => new MutualInterestError("Publish a Find listing to express interest.", 409);
const rateLimited = () => new MutualInterestError("Interest limit reached. Try again later.", 429);

function assertOwner(owner: unknown): asserts owner is string {
  if (!validFindUsername(owner)) throw new MutualInterestError("Invalid account.", 400);
}

function assertPair(owner: unknown, peer: unknown): asserts peer is string {
  assertOwner(owner);
  if (!validFindUsername(peer) || owner === peer) throw new MutualInterestError("Invalid recipient.", 400);
}

async function hasListing(db: D1Database, username: string) {
  return !!(await db.prepare("SELECT 1 AS hit FROM find_profiles WHERE username = ?1").bind(username).first());
}

async function canTarget(db: D1Database, owner: string, peer: string) {
  return !!(await db
    .prepare(`SELECT 1 AS hit WHERE EXISTS (SELECT 1 FROM find_profiles WHERE username = ?2) AND NOT ${blockedSql("?1", "?2")}`)
    .bind(owner, peer)
    .first());
}

/** Owner-only list; never returns rows for peers the owner has not expressed interest in. */
export async function listInterests(db: D1Database, owner: string): Promise<InterestEntry[]> {
  assertOwner(owner);
  const rows = await db
    .prepare(`SELECT i.peer, i.created, ${mutualExpr} AS mutual FROM find_interests i WHERE i.owner = ?1 ORDER BY i.created DESC, i.peer ASC LIMIT ?2`)
    .bind(owner, ACTIVE_INTEREST_LIMIT)
    .all<{ peer: string; created: number; mutual: number }>();
  return rows.results.map((r) => ({ peer: r.peer, mutual: !!r.mutual, created: r.created }));
}

/** Owner-only status for one peer; unilateral peer interest always reads as false. */
export async function getInterest(db: D1Database, owner: string, peer: unknown): Promise<InterestStatus> {
  assertPair(owner, peer);
  const row = await db
    .prepare(`SELECT i.peer, ${mutualExpr} AS mutual FROM find_interests i WHERE i.owner = ?1 AND i.peer = ?2`)
    .bind(owner, peer)
    .first<{ peer: string; mutual: number }>();
  return row ? { peer: row.peer, interested: true, mutual: !!row.mutual } : { peer, interested: false, mutual: false };
}

/** Opt in to interest in a listed peer without creating a connection or DM. */
export async function expressInterest(db: D1Database, owner: string, peer: unknown): Promise<InterestStatus> {
  assertPair(owner, peer);
  const now = Date.now(), since = now - DAY_MS, eventId = crypto.randomUUID();
  const [insert] = await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO find_interests (owner, peer, created, event_id)
         SELECT ?1, ?2, ?3, ?4
         WHERE EXISTS (SELECT 1 FROM find_profiles WHERE username = ?1)
           AND EXISTS (SELECT 1 FROM find_profiles WHERE username = ?2)
           AND NOT ${blockedSql("?1", "?2")}
           AND (SELECT count(*) FROM find_interest_events WHERE owner = ?1 AND created > ?5) < ?6
           AND (SELECT count(*) FROM find_interests WHERE owner = ?1) < ?7`,
      )
      .bind(owner, peer, now, eventId, since, DAILY_INTEREST_LIMIT, ACTIVE_INTEREST_LIMIT),
    db
      .prepare(
        `INSERT OR IGNORE INTO find_interest_events (id, owner, peer, created)
         SELECT ?4, ?1, ?2, ?3
         WHERE EXISTS (SELECT 1 FROM find_interests WHERE owner = ?1 AND peer = ?2 AND event_id = ?4)`,
      )
      .bind(owner, peer, now, eventId),
  ]);

  if (!insert.meta.changes) {
    if (!(await hasListing(db, owner))) throw needsListing();
    const existing = await db.prepare("SELECT 1 AS hit FROM find_interests WHERE owner = ?1 AND peer = ?2").bind(owner, peer).first();
    if (!existing) {
      const exhausted = await db
        .prepare(
          `SELECT 1 AS hit WHERE
           (SELECT count(*) FROM find_interest_events WHERE owner = ?1 AND created > ?2) >= ?3
           OR (SELECT count(*) FROM find_interests WHERE owner = ?1) >= ?4`,
        )
        .bind(owner, since, DAILY_INTEREST_LIMIT, ACTIVE_INTEREST_LIMIT)
        .first();
      throw exhausted ? rateLimited() : unable();
    }
    if (!(await canTarget(db, owner, peer))) throw unable();
  }
  return getInterest(db, owner, peer);
}

/** Revoke the owner's interest only; keeps quota events so churn cannot bypass limits. */
export async function revokeInterest(db: D1Database, owner: string, peer: unknown): Promise<InterestStatus> {
  assertPair(owner, peer);
  await db.prepare("DELETE FROM find_interests WHERE owner = ?1 AND peer = ?2").bind(owner, peer).run();
  return { peer, interested: false, mutual: false };
}

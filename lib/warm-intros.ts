import { validId, validUser } from "./connections.ts";

export type WarmIntro = {
  id: string;
  by: string;
  first: string;
  second: string;
  text: string;
  expires: number;
  state: "sent" | "received" | "waiting" | "ready";
};

export class WarmIntroError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

export const WARM_INTRO_TEXT_MAX = 280;
export const WARM_INTRO_TTL_MS = 14 * 86400000;
export const WARM_INTRO_COOLDOWN_MS = 30 * 86400000;
export const WARM_INTRO_PENDING_LIMIT = 10;
export const WARM_INTRO_DAILY_LIMIT = 20;

const DAY_MS = 86400000;

const changed = () => new WarmIntroError("This introduction changed. Refresh and try again.");
const unavailable = () => new WarmIntroError("Unable to propose this introduction.");

const notBlocked = (a: string, b: string) =>
  `NOT EXISTS (SELECT 1 FROM connection_blocks WHERE (owner = ${a} AND peer = ${b}) OR (owner = ${b} AND peer = ${a}))
   AND NOT EXISTS (SELECT 1 FROM note_blocks WHERE (owner = ${a} AND peer = ${b}) OR (owner = ${b} AND peer = ${a}))`;

const readySql = (alias = "w") => `(${alias}.first_accepted = 1 AND ${alias}.second_accepted = 1)`;

const visibleParticipant = (alias = "w") =>
  `((${alias}.proposer = ?1 AND ${alias}.proposer_dismissed = 0)
    OR (${alias}.first = ?1 AND ${alias}.first_dismissed = 0)
    OR (${alias}.second = ?1 AND ${alias}.second_dismissed = 0))`;

const activeRecipient = (alias = "w") =>
  `((${alias}.first = ?1 AND ${alias}.first_dismissed = 0)
    OR (${alias}.second = ?1 AND ${alias}.second_dismissed = 0))`;

const activeGuards = (alias = "w", nowParam = "?2") =>
  `(${alias}.expires > ${nowParam} OR ${readySql(alias)})
   AND EXISTS (SELECT 1 FROM connections WHERE id = ${alias}.first_connection_id AND state = 'connected')
   AND EXISTS (SELECT 1 FROM connections WHERE id = ${alias}.second_connection_id AND state = 'connected')
   AND EXISTS (SELECT 1 FROM find_profiles WHERE username = ${alias}.first)
   AND EXISTS (SELECT 1 FROM find_profiles WHERE username = ${alias}.second)
   AND (${readySql(alias)} OR NOT EXISTS (SELECT 1 FROM connections WHERE pair_low = ${alias}.pair_low AND pair_high = ${alias}.pair_high))
   AND ${notBlocked(`${alias}.proposer`, `${alias}.first`)}
   AND ${notBlocked(`${alias}.proposer`, `${alias}.second`)}
   AND ${notBlocked(`${alias}.first`, `${alias}.second`)}`;

function introText(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > WARM_INTRO_TEXT_MAX)
    throw new WarmIntroError(`Write an introduction of up to ${WARM_INTRO_TEXT_MAX} characters.`, 400);
  return value.trim();
}

function assertOwner(owner: string) {
  if (!validUser(owner)) throw new WarmIntroError("Invalid account.", 400);
}

function assertIntroId(id: unknown): asserts id is string {
  if (!validId(id)) throw new WarmIntroError("Invalid introduction.", 400);
}

/** Clean link to a public Find listing once both recipients have opted in. */
export function warmIntroProfileLink(username: string): string {
  if (!validUser(username)) throw new WarmIntroError("Invalid username.", 400);
  return `/feed?view=find&q=${encodeURIComponent(`@${username}`)}`;
}

/**
 * List warm introductions visible to owner.
 * Never exposes private acceptance flags: proposers see 'sent' until both opt in,
 * and an unaccepted recipient sees 'received' even if the other has opted in.
 */
export async function listWarmIntros(db: D1Database, owner: string, now = Date.now()): Promise<WarmIntro[]> {
  assertOwner(owner);
  const rows = await db
    .prepare(
      `SELECT
         w.id,
         w.proposer AS "by",
         w.first,
         w.second,
         w.text,
         w.expires,
         CASE
           WHEN ${readySql("w")} THEN 'ready'
           WHEN w.proposer = ?1 THEN 'sent'
           WHEN (w.first = ?1 AND w.first_accepted = 1) OR (w.second = ?1 AND w.second_accepted = 1) THEN 'waiting'
           ELSE 'received'
         END AS state
       FROM warm_intros w
       WHERE ${visibleParticipant("w")}
         AND ${activeGuards("w", "?2")}
       ORDER BY CASE WHEN ${readySql("w")} THEN 0 ELSE 1 END, w.created DESC, w.id ASC
       LIMIT 200`,
    )
    .bind(owner, now)
    .all<WarmIntro>();
  return rows.results;
}

/**
 * Propose a warm intro between two existing accepted connections of owner.
 * Both must have public Find listings, no pairwise blocks (all 3 pairs),
 * no existing connection between them, and no active decline cooldown.
 * All peer-dependent rejections return the same error to prevent graph discovery.
 */
export async function proposeWarmIntro(
  db: D1Database,
  owner: string,
  first: unknown,
  second: unknown,
  value: unknown,
  now = Date.now(),
): Promise<WarmIntro[]> {
  assertOwner(owner);
  if (!validUser(first) || !validUser(second) || owner === first || owner === second || first === second)
    throw new WarmIntroError("Select two different connections to introduce.", 400);
  const text = introText(value);
  const [low, high] = [first, second].sort();
  const id = crypto.randomUUID();
  const expires = now + WARM_INTRO_TTL_MS;

  const [, insert] = await db.batch([
    db
      .prepare(
        `DELETE FROM warm_intros
         WHERE pair_low = ?1 AND pair_high = ?2 AND expires <= ?3 AND NOT ${readySql("warm_intros")}`,
      )
      .bind(low, high, now),
    db
      .prepare(
        `INSERT OR IGNORE INTO warm_intros (
           id, proposer, first, second, pair_low, pair_high,
           first_connection_id, second_connection_id, text, created, expires
         )
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, c1.id, c2.id, ?7, ?8, ?9
         FROM connections c1
         JOIN connections c2
           ON c2.state = 'connected'
           AND ((c2.requester = ?2 AND c2.recipient = ?4) OR (c2.requester = ?4 AND c2.recipient = ?2))
         WHERE c1.state = 'connected'
           AND ((c1.requester = ?2 AND c1.recipient = ?3) OR (c1.requester = ?3 AND c1.recipient = ?2))
           AND EXISTS (SELECT 1 FROM find_profiles WHERE username = ?3)
           AND EXISTS (SELECT 1 FROM find_profiles WHERE username = ?4)
           AND NOT EXISTS (SELECT 1 FROM connections WHERE pair_low = ?5 AND pair_high = ?6)
           AND NOT EXISTS (SELECT 1 FROM connection_cooldowns
             WHERE requester IN (?5, ?6) AND recipient IN (?5, ?6) AND until > ?8)
           AND NOT EXISTS (SELECT 1 FROM warm_intro_cooldowns WHERE pair_low = ?5 AND pair_high = ?6 AND until > ?8)
           AND ${notBlocked("?2", "?3")}
           AND ${notBlocked("?2", "?4")}
           AND ${notBlocked("?3", "?4")}
           AND (SELECT count(*) FROM warm_intro_requests WHERE proposer = ?2 AND created > ?10) < ?11
           AND (SELECT count(*) FROM warm_intros WHERE proposer = ?2 AND NOT ${readySql("warm_intros")} AND expires > ?8) < ?12`,
      )
      .bind(
        id,
        owner,
        first,
        second,
        low,
        high,
        text,
        now,
        expires,
        now - DAY_MS,
        WARM_INTRO_DAILY_LIMIT,
        WARM_INTRO_PENDING_LIMIT,
      ),
    db
      .prepare(
        `INSERT OR IGNORE INTO warm_intro_requests (id, proposer, created)
         SELECT ?1, ?2, ?3
         WHERE EXISTS (SELECT 1 FROM warm_intros WHERE id = ?1 AND proposer = ?2)`,
      )
      .bind(id, owner, now),
  ]);

  if (!insert.meta.changes) {
    const exhausted = await db
      .prepare(
        `SELECT 1 WHERE
           (SELECT count(*) FROM warm_intro_requests WHERE proposer = ?1 AND created > ?2) >= ?3
           OR (SELECT count(*) FROM warm_intros WHERE proposer = ?1 AND NOT ${readySql("warm_intros")} AND expires > ?4) >= ?5`,
      )
      .bind(owner, now - DAY_MS, WARM_INTRO_DAILY_LIMIT, now, WARM_INTRO_PENDING_LIMIT)
      .first();
    if (exhausted)
      throw new WarmIntroError("Introduction limit reached. Check pending introductions or try again tomorrow.", 429);
    throw unavailable();
  }

  return listWarmIntros(db, owner, now);
}

/** Record a recipient's private opt-in. Never creates a chat or connection row. */
export async function acceptWarmIntro(
  db: D1Database,
  owner: string,
  id: unknown,
  now = Date.now(),
): Promise<WarmIntro[]> {
  assertOwner(owner);
  assertIntroId(id);

  const result = await db
    .prepare(
      `UPDATE warm_intros
       SET first_accepted = CASE WHEN first = ?1 THEN 1 ELSE first_accepted END,
           second_accepted = CASE WHEN second = ?1 THEN 1 ELSE second_accepted END
       WHERE id = ?2
         AND ${activeRecipient("warm_intros")}
         AND ${activeGuards("warm_intros", "?3")}`,
    )
    .bind(owner, id, now)
    .run();

  if (!result.meta.changes) {
    const already = await db
      .prepare(
        `SELECT 1 FROM warm_intros
         WHERE id = ?2
           AND ((first = ?1 AND first_accepted = 1 AND first_dismissed = 0)
             OR (second = ?1 AND second_accepted = 1 AND second_dismissed = 0))
           AND ${activeGuards("warm_intros", "?3")}`,
      )
      .bind(owner, id, now)
      .first();
    if (!already) throw changed();
  }

  return listWarmIntros(db, owner, now);
}

/** Privately decline (or revoke opt-in before both accept), deleting the intro and setting a pair cooldown. */
export async function declineWarmIntro(
  db: D1Database,
  owner: string,
  id: unknown,
  now = Date.now(),
): Promise<WarmIntro[]> {
  assertOwner(owner);
  assertIntroId(id);

  const filter = `id = ?2 AND ${activeRecipient("warm_intros")} AND NOT ${readySql("warm_intros")} AND ${activeGuards("warm_intros", "?3")}`;
  const results = await db.batch([
    db
      .prepare(
        `INSERT INTO warm_intro_cooldowns (pair_low, pair_high, until)
         SELECT pair_low, pair_high, ?4 FROM warm_intros WHERE ${filter}
         ON CONFLICT(pair_low, pair_high) DO UPDATE SET until = MAX(warm_intro_cooldowns.until, excluded.until)`,
      )
      .bind(owner, id, now, now + WARM_INTRO_COOLDOWN_MS),
    db.prepare(`DELETE FROM warm_intros WHERE ${filter}`).bind(owner, id, now),
  ]);

  if (!results[1].meta.changes) throw changed();
  return listWarmIntros(db, owner, now);
}

/** Withdraw an unready intro as its proposer. Keeps warm_intro_requests so daily limits hold. */
export async function withdrawWarmIntro(
  db: D1Database,
  owner: string,
  id: unknown,
  now = Date.now(),
): Promise<WarmIntro[]> {
  assertOwner(owner);
  assertIntroId(id);

  const result = await db
    .prepare(
      `DELETE FROM warm_intros
       WHERE id = ?2
         AND proposer = ?1
         AND proposer_dismissed = 0
         AND NOT ${readySql("warm_intros")}
         AND expires > ?3`,
    )
    .bind(owner, id, now)
    .run();

  if (!result.meta.changes) throw changed();
  return listWarmIntros(db, owner, now);
}

/** Dismiss a ready intro from the caller's list only; deletes the row once all three dismiss. */
export async function dismissWarmIntro(
  db: D1Database,
  owner: string,
  id: unknown,
  now = Date.now(),
): Promise<WarmIntro[]> {
  assertOwner(owner);
  assertIntroId(id);

  const [update] = await db.batch([
    db
      .prepare(
        `UPDATE warm_intros
         SET proposer_dismissed = CASE WHEN proposer = ?1 THEN 1 ELSE proposer_dismissed END,
             first_dismissed = CASE WHEN first = ?1 THEN 1 ELSE first_dismissed END,
             second_dismissed = CASE WHEN second = ?1 THEN 1 ELSE second_dismissed END
         WHERE id = ?2
           AND ${readySql("warm_intros")}
           AND ${visibleParticipant("warm_intros")}`,
      )
      .bind(owner, id),
    db
      .prepare(
        `DELETE FROM warm_intros
         WHERE id = ?1
           AND proposer_dismissed = 1
           AND first_dismissed = 1
           AND second_dismissed = 1`,
      )
      .bind(id),
  ]);

  if (!update.meta.changes) throw changed();
  return listWarmIntros(db, owner, now);
}

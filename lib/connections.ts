export type Connection = {
  id: string;
  peer: string;
  state: "sent" | "received" | "connected";
  startedBy: string;
  intro: string;
  updated: number;
  unread: boolean;
  lastText?: string | null;
};
export type DirectMessage = { id: number; by: string; text: string; at: number; requestId?: string };
export class ConnectionError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}
const changed = () => new ConnectionError("This connection changed. Refresh and try again.");
const blockedError = () => new ConnectionError("Unable to send this introduction.");
const usernamePattern = /^[A-Za-z0-9_-]{1,32}$/;
export function validUser(value: unknown): value is string {
  return typeof value === "string" && usernamePattern.test(value);
}
export function validId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
const canonicalId = (id: string) => id.toLowerCase();
export function messageText(value: unknown, max: number) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new ConnectionError(`Write a message of up to ${max} characters.`, 400);
  return value.trim();
}
const member = "(c.requester = ?1 OR c.recipient = ?1)";
const notBlocked = (a: string, b: string) =>
  `NOT EXISTS (SELECT 1 FROM connection_blocks WHERE (owner = ${a} AND peer = ${b}) OR (owner = ${b} AND peer = ${a}))
   AND NOT EXISTS (SELECT 1 FROM note_blocks WHERE (owner = ${a} AND peer = ${b}) OR (owner = ${b} AND peer = ${a}))`;
const select = `SELECT c.id, CASE WHEN c.requester = ?1 THEN c.recipient ELSE c.requester END AS peer,
 CASE WHEN c.state = 'connected' THEN 'connected' WHEN c.requester = ?1 THEN 'sent' ELSE 'received' END AS state,
 c.requester AS startedBy, c.intro, c.updated, CASE WHEN c.requester = ?1 THEN c.requester_unread ELSE c.recipient_unread END AS unread,
 (SELECT text FROM connection_messages m WHERE m.connection_id = c.id ORDER BY m.id DESC LIMIT 1) AS lastText FROM connections c`;
type Row = Omit<Connection, "unread"> & { unread: number };
const asConnection = (r: Row): Connection => ({ ...r, unread: !!r.unread });
type MessageRow = Omit<DirectMessage, "requestId"> & { requestId: string | null };
const asMessage = ({ id, by, text, at, requestId }: MessageRow): DirectMessage =>
  requestId ? { id, by, text, at, requestId } : { id, by, text, at };
async function isBlocked(db: D1Database, a: string, b: string) {
  const row = await db.prepare(`SELECT 1 AS hit WHERE NOT (${notBlocked("?1", "?2")})`).bind(a, b).first();
  return !!row;
}
export async function listConnections(db: D1Database, owner: string): Promise<Connection[]> {
  const rows = await db.prepare(`${select} WHERE ${member} AND ${notBlocked("c.requester", "c.recipient")} ORDER BY c.updated DESC, c.id LIMIT 200`).bind(owner).all<Row>();
  return rows.results.map(asConnection);
}
export async function getConnection(db: D1Database, owner: string, id: string) {
  if (!validId(id)) return null;
  const normalized = canonicalId(id);
  const row = await db.prepare(`${select} WHERE ${member} AND c.id = ?2 AND ${notBlocked("c.requester", "c.recipient")}`).bind(owner, normalized).first<Row>();
  return row ? asConnection(row) : null;
}
export async function getConversation(db: D1Database, owner: string, id: string, before?: number) {
  if (!validId(id)) throw new ConnectionError("Invalid connection.", 400);
  if (before !== undefined && (!Number.isSafeInteger(before) || before < 1))
    throw new ConnectionError("Invalid message cursor.", 400);
  const normalized = canonicalId(id);
  const connection = await getConnection(db, owner, normalized);
  if (!connection) throw new ConnectionError("Connection not found.", 404);
  const rows = await db.prepare(`SELECT m.id, m.author AS "by", m.text, m.at, CASE WHEN m.author = ?1 THEN m.request_id END AS requestId FROM connection_messages m JOIN connections c ON c.id = m.connection_id WHERE ${member} AND c.id = ?2 AND m.id < ?3 AND ${notBlocked("c.requester", "c.recipient")} ORDER BY m.id DESC LIMIT 51`).bind(owner, normalized, before ?? Number.MAX_SAFE_INTEGER).all<MessageRow>();
  return { connection, messages: rows.results.slice(0, 50).reverse().map(asMessage), more: rows.results.length > 50 };
}
async function digest(s: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}
export async function requestConnection(db: D1Database, owner: string, peer: unknown, value: unknown, requestId: string = crypto.randomUUID()) {
  if (!validUser(owner) || !validUser(peer) || owner === peer || !validId(requestId))
    throw new ConnectionError("Invalid recipient or request.", 400);
  const id = canonicalId(requestId);
  const text = messageText(value, 360), fingerprint = await digest(JSON.stringify([peer, text])), now = Date.now();
  const existing = await db.prepare("SELECT owner, peer, fingerprint FROM connection_requests WHERE id = ?1").bind(id).first<{ owner: string; peer: string; fingerprint: string }>();
  if (existing) {
    if (existing.owner !== owner || existing.peer !== peer || existing.fingerprint !== fingerprint) throw changed();
    if (await isBlocked(db, owner, peer)) throw blockedError();
    const connection = await getConnection(db, owner, id);
    if (!connection) throw changed();
    return connection;
  }
  const [low, high] = [owner, peer].sort();
  const [insert] = await db.batch([
    db.prepare(`INSERT OR IGNORE INTO connections(id, requester, recipient, pair_low, pair_high, intro, state, updated)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, 'pending', ?7
      WHERE EXISTS (SELECT 1 FROM find_profiles WHERE username = ?3)
      AND (SELECT count(*) FROM connection_requests WHERE owner = ?2 AND created > ?7 - 86400000) < 20
      AND (SELECT count(*) FROM connections WHERE requester = ?2 AND state = 'pending') < 10
      AND NOT EXISTS (SELECT 1 FROM connection_cooldowns WHERE requester = ?2 AND recipient = ?3 AND until > ?7)
      AND ${notBlocked("?2", "?3")}
      AND NOT EXISTS (SELECT 1 FROM connection_requests WHERE id = ?1)`)
      .bind(id, owner, peer, low, high, text, now),
    db.prepare(`INSERT OR IGNORE INTO connection_requests(id, owner, peer, fingerprint, created)
      SELECT ?1, ?2, ?3, ?4, ?6 WHERE EXISTS (SELECT 1 FROM connections WHERE id = ?1 AND requester = ?2 AND recipient = ?3 AND intro = ?5)`)
      .bind(id, owner, peer, fingerprint, text, now),
  ]);
  if (!insert.meta.changes) {
    const receipt = await db.prepare("SELECT owner, peer, fingerprint FROM connection_requests WHERE id = ?1").bind(id).first<{ owner: string; peer: string; fingerprint: string }>();
    if (receipt) {
      if (receipt.owner !== owner || receipt.peer !== peer || receipt.fingerprint !== fingerprint) throw changed();
      if (await isBlocked(db, owner, peer)) throw blockedError();
    } else {
      const exhausted = await db.prepare(`SELECT 1 WHERE
        (SELECT count(*) FROM connection_requests WHERE owner = ?1 AND created > ?2) >= 20
        OR (SELECT count(*) FROM connections WHERE requester = ?1 AND state = 'pending') >= 10`).bind(owner, now - 86400000).first();
      if (exhausted) throw new ConnectionError("Introduction limit reached. Check pending requests or try again tomorrow.", 429);
      throw blockedError();
    }
  }
  const connection = await getConnection(db, owner, id);
  if (!connection) throw changed();
  return connection;
}
export async function acceptConnection(db: D1Database, owner: string, id: string) {
  if (!validId(id)) throw new ConnectionError("Invalid connection.", 400);
  const normalized = canonicalId(id);
  const result = await db.prepare(`UPDATE connections SET state = 'connected', updated = MAX(updated + 1, ?3), requester_unread = 1, recipient_unread = 0 WHERE id = ?2 AND recipient = ?1 AND state = 'pending' AND ${notBlocked("connections.requester", "connections.recipient")}`).bind(owner, normalized, Date.now()).run();
  if (!result.meta.changes) {
    const c = await getConnection(db, owner, normalized);
    if (!c || c.state !== "connected") throw changed();
    const row = await db.prepare(`SELECT id FROM connections WHERE id = ?1 AND recipient = ?2 AND ${notBlocked("connections.requester", "connections.recipient")}`).bind(normalized, owner).first();
    if (!row) throw changed();
    return c;
  }
  const c = await getConnection(db, owner, normalized);
  if (!c) throw changed();
  return c;
}
export async function sendMessage(db: D1Database, owner: string, id: string, value: unknown, requestId: string) {
  if (!validId(id) || !validId(requestId)) throw new ConnectionError("Invalid message request.", 400);
  const normalizedId = canonicalId(id), normalizedReq = canonicalId(requestId);
  const text = messageText(value, 2000);
  const now = Date.now();
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO connection_messages(connection_id, author, text, at, request_id)
      SELECT id, ?1, ?3, MAX(updated + 1, ?5), ?4 FROM connections WHERE id = ?2 AND state = 'connected' AND (requester = ?1 OR recipient = ?1) AND ${notBlocked("connections.requester", "connections.recipient")}`).bind(owner, normalizedId, text, normalizedReq, now),
    db.prepare(`UPDATE connections SET updated = (SELECT at FROM connection_messages WHERE connection_id = ?2 AND author = ?1 AND request_id = ?4),
      requester_unread = CASE WHEN requester = ?1 THEN 0 ELSE 1 END, recipient_unread = CASE WHEN recipient = ?1 THEN 0 ELSE 1 END
      WHERE id = ?2 AND state = 'connected' AND (requester = ?1 OR recipient = ?1) AND ${notBlocked("connections.requester", "connections.recipient")}
      AND EXISTS (SELECT 1 FROM connection_messages WHERE connection_id = ?2 AND author = ?1 AND request_id = ?4 AND text = ?3 AND at > connections.updated)`)
      .bind(owner, normalizedId, text, normalizedReq),
  ]);
  const row = await db.prepare(`SELECT m.text FROM connection_messages m JOIN connections c ON c.id = m.connection_id WHERE ${member} AND c.id = ?2 AND c.state = 'connected' AND m.author = ?1 AND m.request_id = ?3 AND ${notBlocked("c.requester", "c.recipient")}`).bind(owner, normalizedId, normalizedReq).first<{ text: string }>();
  if (!row || row.text !== text) throw changed();
  const c = await getConnection(db, owner, normalizedId);
  if (!c) throw changed();
  return c;
}
export async function readConnection(db: D1Database, owner: string, id: string, through: number) {
  if (!validId(id)) throw new ConnectionError("Invalid connection.", 400);
  if (!Number.isSafeInteger(through) || through < 0) throw new ConnectionError("Invalid read position.", 400);
  const normalized = canonicalId(id);
  await db.prepare(`UPDATE connections SET requester_unread = CASE WHEN requester = ?1 AND updated <= ?3 THEN 0 ELSE requester_unread END, recipient_unread = CASE WHEN recipient = ?1 AND updated <= ?3 THEN 0 ELSE recipient_unread END WHERE id = ?2 AND (requester = ?1 OR recipient = ?1) AND ${notBlocked("connections.requester", "connections.recipient")}`).bind(owner, normalized, through).run();
  const c = await getConnection(db, owner, normalized);
  if (!c) throw changed();
  return c;
}
export async function endConnection(db: D1Database, owner: string, id: string, action: "decline" | "withdraw" | "disconnect" | "block") {
  if (!validId(id)) throw new ConnectionError("Invalid connection.", 400);
  const normalized = canonicalId(id);
  const filter = action === "decline" ? "recipient = ?1 AND state = 'pending'" : action === "withdraw" ? "requester = ?1 AND state = 'pending'" : action === "disconnect" ? "(requester = ?1 OR recipient = ?1) AND state = 'connected'" : "(requester = ?1 OR recipient = ?1)";
  const statements = [];
  if (action === "decline") statements.push(db.prepare(`INSERT INTO connection_cooldowns(requester, recipient, until) SELECT requester, recipient, ?3 FROM connections WHERE id = ?2 AND ${filter} ON CONFLICT(requester, recipient) DO UPDATE SET until = MAX(connection_cooldowns.until, excluded.until)`).bind(owner, normalized, Date.now() + 30 * 86400000));
  if (action === "block") statements.push(db.prepare(`INSERT OR IGNORE INTO connection_blocks(owner, peer) SELECT ?1, CASE WHEN requester = ?1 THEN recipient ELSE requester END FROM connections WHERE id = ?2 AND ${filter}`).bind(owner, normalized));
  statements.push(db.prepare(`DELETE FROM connections WHERE id = ?2 AND ${filter}`).bind(owner, normalized));
  const results = await db.batch(statements);
  if (!results[results.length - 1].meta.changes) throw changed();
}

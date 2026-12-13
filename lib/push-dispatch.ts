import type { Item } from "./hn.ts";
import { loadPushDevice } from "./push-devices.ts";
import { sendWebPush, type DeviceSubscription, type PushDelivery } from "./web-push.ts";

const DAY = 86400000;
const LEASE_MS = 120000;
// At most 1 max-item + 16 item + 16 parent + 4×3 delivery fetches = 45 external requests.
const NEW_ITEMS = 12, RETRY_ITEMS = 4, DELIVERIES = 4;
type Missing = { item: number; created: number; attempts: number };
type Queued = { device: string; reply: number; username: string; session_hash: string; attempts: number; registered: number };
export type ReplyPushPayload = {
  title: string; body: string; url: string; tag: string; owner: string; device: string; registered: number;
};
export type DispatchServices = {
  maxItem(): Promise<number>;
  item(id: number): Promise<Item | null>;
  deliver(subscription: DeviceSubscription, payload: ReplyPushPayload): Promise<PushDelivery>;
};
type PushConfig = { PUSH_ENABLED?: string; HN_SESSION_KEY?: string; HN_SESSION_KEY_PREVIOUS?: string; VAPID_PUBLIC_KEY?: string; VAPID_PRIVATE_KEY?: string };
async function readHN<T>(path: string): Promise<T> {
  const response = await fetch(`https://hacker-news.firebaseio.com/v0/${path}.json`, {
    cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error("Reply stream is unavailable.");
  }
  return response.json();
}
export async function dispatchPushReplies(db: D1Database, config: PushConfig, origin: string) {
  if (config.PUSH_ENABLED !== "true" || !config.VAPID_PUBLIC_KEY || !config.VAPID_PRIVATE_KEY || !config.HN_SESSION_KEY)
    throw new Error("Reply dispatch is not configured.");
  return dispatchReplies(db, config.HN_SESSION_KEY, {
    maxItem: () => readHN<number>("maxitem"),
    item: id => readHN<Item | null>(`item/${id}`),
    deliver: (subscription, payload) => sendWebPush(subscription, payload, {
      subject: origin, publicKey: config.VAPID_PUBLIC_KEY!, privateKey: config.VAPID_PRIVATE_KEY!,
    }),
  }, Date.now, config.HN_SESSION_KEY_PREVIOUS);
}
export async function runScheduledDispatch(dispatch: () => Promise<Awaited<ReturnType<typeof dispatchReplies>>>) {
  const results = [];
  for (let i = 0; i < 8; i++) {
    const result = await dispatch();
    results.push(result);
    if (result.busy || !result.more) break;
  }
  return { dispatches: results.length, scanned: results.reduce((sum, result) => sum + result.scanned, 0),
    accepted: results.reduce((sum, result) => sum + result.accepted, 0), more: results.at(-1)?.more ?? false,
    busy: results.at(-1)?.busy ?? false };
}
const fence = "EXISTS (SELECT 1 FROM push_state WHERE id = 'replies' AND lease = ? AND lease_until > ?)";
const retryDelay = (attempts: number) => Math.min(3600000, 60000 * 2 ** Math.min(attempts, 6));
const validId = (value: number) => Number.isSafeInteger(value) && value > 0;
function liveReply(item: Item | null, now: number): item is Item & { by: string; parent: number } {
  return Boolean(item && item.type === "comment" && item.by && item.parent && validId(item.parent) &&
    !item.dead && !item.deleted && Number.isFinite(item.time) && item.time * 1000 > now - DAY);
}
const incomplete = (item: Item | null) => !item || !item.type ||
  (item.type === "comment" && !item.dead && !item.deleted && (!item.by || !item.parent || !Number.isFinite(item.time)));
function excerpt(text = "") {
  return text.replace(/<[^>]*>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim().slice(0, 220);
}

export async function dispatchReplies(db: D1Database, secret: string, services: DispatchServices, clock = Date.now, previous?: string) {
  const started = clock(), lease = crypto.randomUUID();
  await db.prepare("INSERT INTO push_state (id) VALUES ('replies') ON CONFLICT(id) DO NOTHING").run();
  const state = await db.prepare(`UPDATE push_state SET lease = ?, lease_until = ?
    WHERE id = 'replies' AND lease_until <= ? RETURNING cursor`).bind(lease, started + LEASE_MS, started).first<{ cursor: number }>();
  if (!state) return { busy: true, scanned: 0, accepted: 0, more: false };
  async function renew() {
    const now = clock();
    const r = await db.prepare("UPDATE push_state SET lease_until = ? WHERE id = 'replies' AND lease = ? AND lease_until > ?")
      .bind(now + LEASE_MS, lease, now).run();
    if (r.meta.changes !== 1) throw new Error("Reply dispatch lease expired.");
  }
  async function commit(statements: D1PreparedStatement[]) {
    await renew();
    const now = clock();
    const result = await db.batch([...statements,
      db.prepare(`UPDATE push_state SET lease_until = lease_until WHERE id = 'replies' AND lease = ? AND lease_until > ?`).bind(lease, now),
    ]);
    if (result.at(-1)?.meta.changes !== 1) throw new Error("Reply dispatch lease expired.");
  }
  // A request-local cache avoids repeating discovery reads during delivery.
  const items = new Map<number, Promise<Item | null>>();
  const item = (id: number) => {
    if (!items.has(id)) items.set(id, services.item(id).then(value => {
      if (value !== null && (!value || value.id !== id)) throw new Error("Unexpected Hacker News item.");
      return value;
    }));
    return items.get(id)!;
  };
  try {
    await commit([db.prepare(`DELETE FROM push_devices WHERE id IN (SELECT p.id FROM push_devices p
      JOIN sessions s ON s.token_hash = p.session_hash WHERE s.expires <= ? LIMIT 100) AND ${fence}`)
      .bind(clock(), lease, clock())]);
    const baseline = await db.prepare(`SELECT min(p.after_item) AS baseline FROM push_devices p
      JOIN sessions s ON s.token_hash = p.session_hash AND s.username = p.username WHERE s.expires > ?`)
      .bind(started).first<{ baseline: number | null }>();
    if (baseline?.baseline == null) {
      await commit([db.prepare(`UPDATE push_state SET checked = ? WHERE id = 'replies' AND ${fence}`).bind(clock(), lease, clock()),
        db.prepare(`DELETE FROM push_missing WHERE item IN (SELECT item FROM push_missing WHERE created <= ? LIMIT 100) AND ${fence}`)
        .bind(clock() - DAY, lease, clock()),
        db.prepare(`DELETE FROM push_outbox WHERE rowid IN (SELECT rowid FROM push_outbox WHERE created <= ? LIMIT 100) AND ${fence}`)
          .bind(clock() - DAY, lease, clock())]);
      return { busy: false, scanned: 0, accepted: 0, more: false };
    }
    const maximum = await services.maxItem();
    if (!validId(maximum)) throw new Error("Reply stream is unavailable.");
    const after = Math.max(state.cursor, baseline.baseline);
    const through = Math.max(after, Math.min(maximum, after + NEW_ITEMS));
    const pending = await db.prepare("SELECT item,created,attempts FROM push_missing WHERE due <= ? AND created > ? ORDER BY due,item LIMIT ?")
      .bind(started, started - DAY, RETRY_ITEMS).all<Missing>();
    const missing = new Map(pending.results.map(row => [row.item, row]));
    const ids = [...new Set([...Array.from({ length: through - after }, (_, i) => after + i + 1), ...missing.keys()])];
    const results: { id: number; retry: boolean; reply?: Item; owner?: string }[] = [];
    for (let offset = 0; offset < ids.length; offset += 6) {
      await renew();
      results.push(...await Promise.all(ids.slice(offset, offset + 6).map(async id => {
        const reply = await item(id);
        if (incomplete(reply))
          return { id, retry: true };
        if (!liveReply(reply, started)) return { id, retry: false };
        const parent = await item(reply.parent);
        if (!parent || (!parent.dead && !parent.deleted && !parent.by)) return { id, retry: true };
        if (parent.dead || parent.deleted || !parent.by || parent.by === reply.by) return { id, retry: false };
        return { id, retry: false, reply, owner: parent.by };
      })));
    }
    const now = clock(), statements: D1PreparedStatement[] = [];
    for (const result of results) {
      if (result.retry) {
        const previous = missing.get(result.id);
        statements.push(db.prepare(`INSERT INTO push_missing (item,created,due,attempts) SELECT ?,?,?,? WHERE ${fence}
          ON CONFLICT(item) DO UPDATE SET due = excluded.due, attempts = excluded.attempts`)
          .bind(result.id, previous?.created ?? now, now + retryDelay(previous?.attempts ?? 0), (previous?.attempts ?? 0) + 1, lease, now));
      } else {
        statements.push(db.prepare(`DELETE FROM push_missing WHERE item = ? AND ${fence}`).bind(result.id, lease, now));
        if (result.reply && result.owner) statements.push(db.prepare(`INSERT INTO push_outbox (device,reply,username,session_hash,created,due)
          SELECT p.id,?,p.username,p.session_hash,?,? FROM push_devices p
          JOIN sessions s ON s.token_hash = p.session_hash AND s.username = p.username
          WHERE p.username = ? AND p.after_item < ? AND s.expires > ? AND ${fence}
          ON CONFLICT(device,reply) DO NOTHING`)
          .bind(result.id, now, now, result.owner, result.id, now, lease, now));
      }
    }
    statements.push(db.prepare(`UPDATE push_state SET cursor = ? WHERE id = 'replies' AND ${fence}`).bind(through, lease, now));
    await commit(statements);

    const queue = await db.prepare(`SELECT q.*,p.created AS registered FROM push_outbox q JOIN push_devices p
      ON p.id = q.device AND p.session_hash = q.session_hash AND p.username = q.username AND p.after_item < q.reply
      JOIN sessions s ON s.token_hash = q.session_hash AND s.username = q.username
      WHERE q.status = 'pending' AND q.due <= ? AND q.created > ? AND s.expires > ? ORDER BY q.due,q.reply LIMIT ?`)
      .bind(clock(), clock() - DAY, clock(), DELIVERIES).all<Queued>();
    let accepted = 0;
    for (const job of queue.results) {
      await renew();
      const reply = await item(job.reply);
      const parent = liveReply(reply, clock()) ? await item(reply.parent) : null;
      let status = "dropped", due = clock();
      if (incomplete(reply) || (liveReply(reply, clock()) && (!parent || (!parent.deleted && !parent.dead && !parent.by)))) {
        status = "pending";
        due += retryDelay(job.attempts);
      }
      if (liveReply(reply, clock()) && parent && !parent.deleted && !parent.dead && parent.by === job.username && reply.by !== job.username) {
        let subscription: DeviceSubscription | null = null;
        try { subscription = await loadPushDevice(db, job.device, secret, clock(), { username: job.username, sessionHash: job.session_hash }, previous); }
        catch { status = "rejected"; }
        // Network delivery cannot share a database transaction; recheck after all crypto awaits.
        const current = subscription && await db.prepare(`SELECT 1 AS found FROM push_devices p
          JOIN sessions s ON s.token_hash = p.session_hash AND s.username = p.username
          WHERE p.id = ? AND p.session_hash = ? AND p.username = ? AND p.created = ? AND p.after_item < ? AND s.expires > ? AND ${fence}`)
          .bind(job.device, job.session_hash, job.username, job.registered, job.reply, clock(), lease, clock()).first();
        if (subscription && current) {
          const result = await services.deliver(subscription, {
            title: `${reply.by} replied to you`, body: excerpt(reply.text), url: `/feed?post=${reply.id}`,
            tag: `hacx-reply-${reply.id}`, owner: job.username, device: job.device, registered: job.registered,
          });
          if (result.kind === "accepted") { status = "accepted"; accepted++; }
          else if (result.kind === "retry") { status = "pending"; due = Math.max(result.retryAt, clock() + retryDelay(job.attempts)); }
          else if (result.kind === "rejected") { status = "rejected"; }
          else {
            await commit([db.prepare(`DELETE FROM push_devices WHERE id = ? AND session_hash = ? AND username = ? AND ${fence}`)
              .bind(job.device, job.session_hash, job.username, lease, clock())]);
            continue;
          }
        }
      }
      await commit([db.prepare(`UPDATE push_outbox SET status = ?,due = ?,attempts = attempts + 1
        WHERE device = ? AND reply = ? AND session_hash = ? AND username = ? AND ${fence}`)
        .bind(status, due, job.device, job.reply, job.session_hash, job.username, lease, clock())]);
    }
    const end = clock();
    await commit([
      db.prepare(`DELETE FROM push_missing WHERE item IN (SELECT item FROM push_missing WHERE created <= ? LIMIT 100) AND ${fence}`).bind(end - DAY, lease, end),
      db.prepare(`DELETE FROM push_outbox WHERE rowid IN (SELECT rowid FROM push_outbox q WHERE created <= ? OR
        NOT EXISTS (SELECT 1 FROM push_devices p WHERE p.id = q.device AND p.session_hash = q.session_hash AND p.username = q.username AND p.after_item < q.reply) LIMIT 100) AND ${fence}`)
        .bind(end - DAY, lease, end),
    ]);
    const due = await db.prepare("SELECT 1 AS found FROM push_outbox WHERE status = 'pending' AND due <= ? AND created > ? LIMIT 1").bind(end, end - DAY).first();
    const retryDue = await db.prepare("SELECT 1 AS found FROM push_missing WHERE due <= ? AND created > ? LIMIT 1").bind(end, end - DAY).first();
    await commit([db.prepare(`UPDATE push_state SET checked = ? WHERE id = 'replies' AND ${fence}`).bind(clock(), lease, clock())]);
    return { busy: false, scanned: through - after, accepted, more: through < maximum || Boolean(due || retryDue) };
  } finally {
    await db.prepare("UPDATE push_state SET lease = NULL,lease_until = 0 WHERE id = 'replies' AND lease = ?").bind(lease).run();
  }
}

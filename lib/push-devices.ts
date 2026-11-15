import { seal, unsealWithRotation } from "./session-crypto.ts";
import { parseDeviceSubscription, type DeviceSubscription } from "./web-push.ts";

type Owner = { username: string; sessionHash: string };
type DeviceRow = { id: string; username: string; session_hash: string; key_hash: string; sealed: string };
async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}
const keyHash = (subscription: DeviceSubscription) => digest(`${subscription.keys.p256dh}:${subscription.keys.auth}`);

export class PushRevisionConflict extends Error {
  constructor() {
    super("Reply alert settings changed. Refresh settings and try again.");
    this.name = "PushRevisionConflict";
  }
}

export async function sessionPushRevision(db: D1Database, owner: Owner, now = Date.now()): Promise<string | null> {
  const row = await db.prepare(`SELECT o.revision FROM push_operations o
    JOIN sessions s ON s.token_hash = o.session_hash
    WHERE o.session_hash = ? AND s.username = ? AND s.expires > ?`)
    .bind(owner.sessionHash, owner.username, now).first<{ revision: string }>();
  return row?.revision ?? null;
}

function claimPushOperation(db: D1Database, owner: Owner, expectedRevision: string | null, revision: string, now: number,
  expectedDevice?: { id: string; registered: number }) {
  const expectedRegistration = expectedDevice
    ? `AND EXISTS (SELECT 1 FROM push_devices d WHERE d.session_hash = s.token_hash AND d.username = s.username AND d.id = ? AND d.created = ?)`
    : "";
  return db.prepare(`INSERT INTO push_operations (session_hash,revision)
    SELECT s.token_hash,? FROM sessions s
    WHERE s.token_hash = ? AND s.username = ? AND s.expires > ?
      AND ((? IS NULL AND NOT EXISTS (SELECT 1 FROM push_operations p WHERE p.session_hash = s.token_hash))
        OR EXISTS (SELECT 1 FROM push_operations p WHERE p.session_hash = s.token_hash AND p.revision = ?))
      ${expectedRegistration}
    ON CONFLICT(session_hash) DO UPDATE SET revision = excluded.revision
    WHERE push_operations.revision = ?`)
    .bind(revision, owner.sessionHash, owner.username, now, expectedRevision, expectedRevision,
      ...(expectedDevice ? [expectedDevice.id, expectedDevice.registered] : []), expectedRevision);
}

const claimedOperation = `EXISTS (SELECT 1 FROM push_operations o
  JOIN sessions active_session ON active_session.token_hash = o.session_hash
  WHERE o.session_hash = ? AND o.revision = ? AND active_session.username = ? AND active_session.expires > ?)`;

export async function registerPushDevice(db: D1Database, owner: Owner, input: unknown, afterItem: number, secret: string,
  now = Date.now(), expectedRevision?: string | null) {
  if (!Number.isSafeInteger(afterItem) || afterItem < 1) throw new Error("Reply baseline is unavailable.");
  const expected = expectedRevision === undefined ? await sessionPushRevision(db, owner, now) : expectedRevision;
  const revision = crypto.randomUUID();
  const subscription = parseDeviceSubscription(input);
  const id = await digest(subscription.endpoint), fingerprint = await keyHash(subscription);
  const sealed = await seal(JSON.stringify({ ...owner, subscription }), secret);
  const results = await db.batch([
    claimPushOperation(db, owner, expected, revision, now),
    db.prepare(`DELETE FROM push_devices WHERE session_hash = ? AND username = ? AND id <> ?
      AND NOT EXISTS (SELECT 1 FROM push_devices WHERE id = ? AND key_hash <> ?
        AND NOT (username = ? AND session_hash = ?))
      AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ? AND username = ? AND expires > ?)
      AND ${claimedOperation}`)
      .bind(owner.sessionHash, owner.username, id, id, fingerprint, owner.username, owner.sessionHash, owner.sessionHash,
        owner.username, now, owner.sessionHash, revision, owner.username, now),
    db.prepare(`INSERT INTO push_devices (id,username,session_hash,key_hash,sealed,after_item,created)
      SELECT ?,s.username,s.token_hash,?,?,?,? FROM sessions s WHERE s.token_hash = ? AND s.username = ? AND s.expires > ?
        AND EXISTS (SELECT 1 FROM push_operations o WHERE o.session_hash = s.token_hash AND o.revision = ?)
      ON CONFLICT(id) DO UPDATE SET
        after_item = CASE WHEN push_devices.session_hash = excluded.session_hash AND push_devices.username = excluded.username AND push_devices.key_hash = excluded.key_hash
          THEN push_devices.after_item ELSE excluded.after_item END,
        created = CASE WHEN push_devices.session_hash = excluded.session_hash AND push_devices.username = excluded.username AND push_devices.key_hash = excluded.key_hash
          THEN push_devices.created WHEN excluded.created > push_devices.created THEN excluded.created ELSE push_devices.created + 1 END,
        username = excluded.username, session_hash = excluded.session_hash, key_hash = excluded.key_hash, sealed = excluded.sealed
      WHERE (push_devices.key_hash = excluded.key_hash OR
        (push_devices.username = excluded.username AND push_devices.session_hash = excluded.session_hash))
        AND ${claimedOperation}`)
      .bind(id, fingerprint, sealed, afterItem, now, owner.sessionHash, owner.username, now, revision,
        owner.sessionHash, revision, owner.username, now),
    // Match the exact encrypted registration written by this batch, including monotonic timestamp bumps.
    db.prepare(`UPDATE push_state SET cursor = ?, lease = NULL, lease_until = 0 WHERE id = 'replies' AND cursor > ?
      AND ${claimedOperation}
      AND EXISTS (SELECT 1 FROM push_devices p JOIN sessions s ON s.token_hash = p.session_hash AND s.username = p.username
        WHERE p.id = ? AND p.username = ? AND p.session_hash = ? AND p.key_hash = ? AND p.sealed = ? AND p.after_item = ? AND s.expires > ?)`)
      .bind(afterItem, afterItem, owner.sessionHash, revision, owner.username, now, id, owner.username, owner.sessionHash,
        fingerprint, sealed, afterItem, now),
  ]);
  if (results[0].meta.changes !== 1) throw new PushRevisionConflict();
  if (results[2].meta.changes !== 1) throw new Error("Device registration changed. Reload Hacx and try again.");
  return id;
}

export async function sessionPushDevice(db: D1Database, owner: Owner, now = Date.now()): Promise<{
  id: string; registered: number; issue: "delivery_rejected" | null;
} | null> {
  return db.prepare(`SELECT p.id,p.created AS registered,
      CASE WHEN (SELECT q.status FROM push_outbox q
        WHERE q.device = p.id AND q.session_hash = p.session_hash AND q.username = p.username
          AND q.reply > p.after_item AND q.status IN ('accepted','rejected') ORDER BY q.reply DESC LIMIT 1) = 'rejected'
        THEN 'delivery_rejected' ELSE NULL END AS issue
    FROM push_devices p JOIN sessions s ON s.token_hash = p.session_hash AND s.username = p.username
    WHERE p.session_hash = ? AND p.username = ? AND s.expires > ?`)
    .bind(owner.sessionHash, owner.username, now).first<{ id: string; registered: number; issue: "delivery_rejected" | null }>();
}

export async function revokePushDevice(db: D1Database, owner: Owner, expected?: { id: string; registered: number },
  expectedRevision?: string | null, now = Date.now()) {
  const explicitRevision = expectedRevision !== undefined;
  const expectedStamp = explicitRevision ? expectedRevision : await sessionPushRevision(db, owner, now);
  const revision = crypto.randomUUID();
  const results = await db.batch([
    claimPushOperation(db, owner, expectedStamp, revision, now, expected),
    db.prepare(`DELETE FROM push_devices WHERE session_hash = ? AND username = ?
      ${expected ? "AND id = ? AND created = ?" : ""}
      AND ${claimedOperation}`)
      .bind(owner.sessionHash, owner.username, ...(expected ? [expected.id, expected.registered] : []),
        owner.sessionHash, revision, owner.username, now),
  ]);
  if (results[0].meta.changes !== 1) {
    if (explicitRevision) throw new PushRevisionConflict();
    return;
  }
  if (expected && results[1].meta.changes !== 1 && explicitRevision) throw new PushRevisionConflict();
}

export async function loadPushDevice(db: D1Database, id: string, secret: string, now = Date.now(), owner?: Owner, previous?: string): Promise<DeviceSubscription | null> {
  const row = await db.prepare(`SELECT p.* FROM push_devices p JOIN sessions s ON s.token_hash = p.session_hash AND s.username = p.username
    WHERE p.id = ? AND s.expires > ?`).bind(id, now).first<DeviceRow>();
  if (!row) return null;
  if (owner && (row.username !== owner.username || row.session_hash !== owner.sessionHash)) return null;
  try {
    const opened = await unsealWithRotation(row.sealed, { current: secret, previous });
    const decoded = JSON.parse(opened.value);
    if (opened.needsReseal) {
      const sealed = await seal(opened.value, secret);
      await db.prepare("UPDATE push_devices SET sealed = ? WHERE id = ? AND sealed = ?")
        .bind(sealed, row.id, row.sealed).run();
    }
    if (decoded.username !== row.username || decoded.sessionHash !== row.session_hash) throw new Error();
    const subscription = parseDeviceSubscription(decoded.subscription);
    if (await digest(subscription.endpoint) !== row.id || await keyHash(subscription) !== row.key_hash) throw new Error();
    return subscription;
  } catch { throw new Error("Device subscription is unavailable. Enable reply alerts again."); }
}

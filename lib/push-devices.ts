import { seal, unseal } from "./session-crypto.ts";
import { parseDeviceSubscription, type DeviceSubscription } from "./web-push.ts";

type Owner = { username: string; sessionHash: string };
type DeviceRow = { id: string; username: string; session_hash: string; key_hash: string; sealed: string };
async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}
const keyHash = (subscription: DeviceSubscription) => digest(`${subscription.keys.p256dh}:${subscription.keys.auth}`);

export async function registerPushDevice(db: D1Database, owner: Owner, input: unknown, afterItem: number, secret: string, now = Date.now()) {
  if (!Number.isSafeInteger(afterItem) || afterItem < 1) throw new Error("Reply baseline is unavailable.");
  const subscription = parseDeviceSubscription(input);
  const id = await digest(subscription.endpoint), fingerprint = await keyHash(subscription);
  const sealed = await seal(JSON.stringify({ ...owner, subscription }), secret);
  const results = await db.batch([
    db.prepare(`DELETE FROM push_devices WHERE session_hash = ? AND username = ? AND id <> ?
      AND NOT EXISTS (SELECT 1 FROM push_devices WHERE id = ? AND key_hash <> ?)
      AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ? AND username = ? AND expires > ?)`)
      .bind(owner.sessionHash, owner.username, id, id, fingerprint, owner.sessionHash, owner.username, now),
    db.prepare(`INSERT INTO push_devices (id,username,session_hash,key_hash,sealed,after_item,created)
      SELECT ?,username,token_hash,?,?,?,? FROM sessions WHERE token_hash = ? AND username = ? AND expires > ?
      ON CONFLICT(id) DO UPDATE SET
        after_item = CASE WHEN push_devices.session_hash = excluded.session_hash AND push_devices.username = excluded.username THEN push_devices.after_item ELSE excluded.after_item END,
        created = CASE WHEN push_devices.session_hash = excluded.session_hash AND push_devices.username = excluded.username THEN push_devices.created ELSE excluded.created END,
        username = excluded.username, session_hash = excluded.session_hash, sealed = excluded.sealed
      WHERE push_devices.key_hash = excluded.key_hash`)
      .bind(id, fingerprint, sealed, afterItem, now, owner.sessionHash, owner.username, now),
    // Cover replies scanned while the browser was completing registration.
    db.prepare(`UPDATE push_state SET cursor = ?, lease = NULL, lease_until = 0 WHERE id = 'replies' AND cursor > ?
      AND EXISTS (SELECT 1 FROM push_devices p JOIN sessions s ON s.token_hash = p.session_hash AND s.username = p.username
        WHERE p.id = ? AND p.username = ? AND p.session_hash = ? AND p.key_hash = ? AND p.created = ? AND p.after_item = ? AND s.expires > ?)`)
      .bind(afterItem, afterItem, id, owner.username, owner.sessionHash, fingerprint, now, afterItem, now),
  ]);
  if (results[1].meta.changes !== 1) throw new Error("Device registration changed. Reload Hacx and try again.");
  return id;
}

export async function sessionPushDevice(db: D1Database, owner: Owner, now = Date.now()): Promise<{ id: string; registered: number } | null> {
  return db.prepare(`SELECT p.id,p.created AS registered FROM push_devices p JOIN sessions s ON s.token_hash = p.session_hash AND s.username = p.username
    WHERE p.session_hash = ? AND p.username = ? AND s.expires > ?`)
    .bind(owner.sessionHash, owner.username, now).first<{ id: string; registered: number }>();
}

export async function revokePushDevice(db: D1Database, owner: Owner) {
  await db.prepare("DELETE FROM push_devices WHERE session_hash = ? AND username = ?")
    .bind(owner.sessionHash, owner.username).run();
}

export async function loadPushDevice(db: D1Database, id: string, secret: string, now = Date.now(), owner?: Owner): Promise<DeviceSubscription | null> {
  const row = await db.prepare(`SELECT p.* FROM push_devices p JOIN sessions s ON s.token_hash = p.session_hash AND s.username = p.username
    WHERE p.id = ? AND s.expires > ?`).bind(id, now).first<DeviceRow>();
  if (!row) return null;
  if (owner && (row.username !== owner.username || row.session_hash !== owner.sessionHash)) return null;
  try {
    const decoded = JSON.parse(await unseal(row.sealed, secret));
    if (decoded.username !== row.username || decoded.sessionHash !== row.session_hash) throw new Error();
    const subscription = parseDeviceSubscription(decoded.subscription);
    if (await digest(subscription.endpoint) !== row.id || await keyHash(subscription) !== row.key_hash) throw new Error();
    return subscription;
  } catch { throw new Error("Device subscription is unavailable. Enable reply alerts again."); }
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { sqliteD1 } from "./sqlite-d1.ts";
import { randomBytes } from "node:crypto";
import { generateVAPIDKeys } from "web-push";
import { registerPushDevice, sessionPushDevice, revokePushDevice, loadPushDevice } from "../lib/push-devices.ts";

const secret = "a".repeat(64), now = 1000;
const alice = { username: "alice", sessionHash: "a".repeat(64) };
const bob = { username: "bob", sessionHash: "b".repeat(64) };
function subscription(token: string) {
  return { endpoint: `https://fcm.googleapis.com/fcm/send/${token}`,
    keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString("base64url") } };
}
function fixture() {
  const { sql, db } = sqliteD1();
  for (const owner of [alice, bob]) sql.prepare("INSERT INTO sessions VALUES (?,?,?,?)").run(owner.sessionHash, owner.username, "fixture", now + 10000);
  return { sql, db };
}

test("subscription material is encrypted and same-key registration preserves baseline and timestamp", async () => {
  const { db, sql } = fixture();
  try {
    const input = subscription("private-endpoint");
    const id = await registerPushDevice(db, alice, input, 100, secret, now);
    assert.deepEqual(await sessionPushDevice(db, alice, now), { id, registered: now, issue: null });
    assert.deepEqual(await loadPushDevice(db, id, secret, now), input);
    const row = sql.prepare("SELECT * FROM push_devices").get()!;
    for (const value of [input.endpoint, input.keys.auth, input.keys.p256dh]) assert.equal(String(row.sealed).includes(value), false);
    await registerPushDevice(db, alice, input, 200, secret, now + 1);
    assert.equal(sql.prepare("SELECT after_item FROM push_devices").get()!.after_item, 100);
    assert.equal(sql.prepare("SELECT created FROM push_devices").get()!.created, now);
    assert.deepEqual(await sessionPushDevice(db, alice, now + 1), { id, registered: now, issue: null });
  } finally { sql.close(); }
});

test("a conflicting endpoint claim preserves both accounts' existing devices", async () => {
  const { db, sql } = fixture();
  try {
    const first = subscription("alice"), second = subscription("bob");
    const a = await registerPushDevice(db, alice, first, 100, secret, now);
    const b = await registerPushDevice(db, bob, second, 100, secret, now);
    await assert.rejects(registerPushDevice(db, bob, { ...second, endpoint: first.endpoint }, 200, secret, now));
    assert.equal((await sessionPushDevice(db, alice, now))?.id, a);
    assert.equal((await sessionPushDevice(db, bob, now))?.id, b);
    await revokePushDevice(db, { ...bob, username: alice.username });
    assert.equal((await sessionPushDevice(db, bob, now))?.id, b);
  } finally { sql.close(); }
});

test("a different session must prove existing keys before rebinding the endpoint", async () => {
  const { db, sql } = fixture();
  const nextSession = { username: alice.username, sessionHash: "c".repeat(64) };
  try {
    sql.prepare("INSERT INTO sessions VALUES (?,?,?,?)").run(nextSession.sessionHash, nextSession.username, "fixture", now + 10000);
    const input = subscription("session-bound-device");
    const id = await registerPushDevice(db, alice, input, 100, secret, now);
    const changed = { ...input, keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString("base64url") } };
    await assert.rejects(registerPushDevice(db, nextSession, changed, 200, secret, now));
    assert.deepEqual(await sessionPushDevice(db, alice, now), { id, registered: now, issue: null });
    assert.equal(await sessionPushDevice(db, nextSession, now), null);
    await registerPushDevice(db, nextSession, input, 200, secret, now);
    assert.equal(await sessionPushDevice(db, alice, now), null);
    assert.deepEqual(await sessionPushDevice(db, nextSession, now), { id, registered: now + 1, issue: null });
    assert.equal(sql.prepare("SELECT after_item FROM push_devices").get()!.after_item, 200);
  } finally { sql.close(); }
});

test("a device changing accounts with its existing keys gets a fresh monotonic registration", async () => {
  const { db, sql } = fixture();
  try {
    const input = subscription("shared-device");
    const id = await registerPushDevice(db, alice, input, 100, secret, now);
    await registerPushDevice(db, bob, input, 200, secret, now);
    assert.equal(await sessionPushDevice(db, alice, now), null);
    assert.deepEqual(await sessionPushDevice(db, bob, now), { id, registered: now + 1, issue: null });
    assert.equal(sql.prepare("SELECT after_item FROM push_devices").get()!.after_item, 200);
    assert.deepEqual(await loadPushDevice(db, id, secret, now), input);
  } finally { sql.close(); }
});

test("same-session key rotation resets the baseline and fences a delayed old disable", async () => {
  const { db, sql } = fixture();
  try {
    const input = subscription("rotating-device");
    const id = await registerPushDevice(db, alice, input, 100, secret, now);
    sql.prepare("INSERT INTO push_state (id,cursor,lease,lease_until) VALUES ('replies',300,'active',?)").run(now + 10000);
    const rotated = { ...input, keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString("base64url") } };
    await registerPushDevice(db, alice, rotated, 200, secret, now);
    assert.deepEqual(await sessionPushDevice(db, alice, now), { id, registered: now + 1, issue: null });
    assert.deepEqual(await loadPushDevice(db, id, secret, now), rotated);
    assert.equal(sql.prepare("SELECT after_item FROM push_devices").get()!.after_item, 200);
    let state = sql.prepare("SELECT cursor,lease FROM push_state").get()!;
    assert.equal(state.cursor, 200);
    assert.equal(state.lease, null);
    sql.prepare("UPDATE push_state SET cursor = 400,lease = 'active',lease_until = ? WHERE id = 'replies'").run(now + 10000);
    const rotatedAgain = { ...rotated, keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString("base64url") } };
    await registerPushDevice(db, alice, rotatedAgain, 250, secret, now);
    assert.deepEqual(await sessionPushDevice(db, alice, now), { id, registered: now + 2, issue: null });
    assert.deepEqual(await loadPushDevice(db, id, secret, now), rotatedAgain);
    assert.equal(sql.prepare("SELECT after_item FROM push_devices").get()!.after_item, 250);
    state = sql.prepare("SELECT cursor,lease FROM push_state").get()!;
    assert.equal(state.cursor, 250);
    assert.equal(state.lease, null);
    await revokePushDevice(db, alice, { id, registered: now });
    await revokePushDevice(db, alice, { id, registered: now + 1 });
    assert.deepEqual(await sessionPushDevice(db, alice, now), { id, registered: now + 2, issue: null });
    await revokePushDevice(db, alice, { id, registered: now + 2 });
    assert.equal(await sessionPushDevice(db, alice, now), null);
  } finally { sql.close(); }
});

test("device replacement is atomic when a database write fails", async () => {
  const { db, sql } = fixture();
  try {
    const first = subscription("before"), second = subscription("after");
    const previous = await registerPushDevice(db, alice, first, 100, secret, now);
    sql.exec("CREATE TRIGGER reject_insert BEFORE INSERT ON push_devices BEGIN SELECT RAISE(ABORT, 'fixture failure'); END");
    await assert.rejects(registerPushDevice(db, alice, second, 200, secret, now));
    assert.equal((await sessionPushDevice(db, alice, now))?.id, previous);
    assert.deepEqual(await loadPushDevice(db, previous, secret, now), first);
    sql.exec("DROP TRIGGER reject_insert");
    const replacement = await registerPushDevice(db, alice, second, 200, secret, now);
    assert.equal((await sessionPushDevice(db, alice, now))?.id, replacement);
    assert.equal(await loadPushDevice(db, previous, secret, now), null);
    assert.equal(sql.prepare("SELECT count(*) AS count FROM push_devices").get()!.count, 1);
  } finally { sql.close(); }
});

test("latest accepted or rejected outbox result controls the private device issue", async () => {
  const { db, sql } = fixture();
  try {
    const id = await registerPushDevice(db, alice, subscription("issue-device"), 100, secret, now);
    sql.prepare("INSERT INTO push_outbox (device,reply,username,session_hash,created,due,status) VALUES (?,?,?,?,?,?,?)")
      .run(id, 101, alice.username, alice.sessionHash, now, now, "rejected");
    assert.deepEqual(await sessionPushDevice(db, alice, now), { id, registered: now, issue: "delivery_rejected" });
    sql.prepare("INSERT INTO push_outbox (device,reply,username,session_hash,created,due,status) VALUES (?,?,?,?,?,?,?)")
      .run(id, 102, alice.username, alice.sessionHash, now + 1, now + 1, "accepted");
    const registration = await sessionPushDevice(db, alice, now);
    assert.deepEqual(registration, { id, registered: now, issue: null });
    sql.prepare("INSERT INTO push_outbox (device,reply,username,session_hash,created,due,status) VALUES (?,?,?,?,?,?,?)")
      .run(id, 999, bob.username, bob.sessionHash, now + 2, now + 2, "rejected");
    assert.equal((await sessionPushDevice(db, alice, now))?.issue, null);
    assert.ok(registration);
    assert.deepEqual(Object.keys(registration), ["id", "registered", "issue"]);
  } finally { sql.close(); }
});

test("session expiry blocks reads and registration; logout cascades device revocation", async () => {
  const { db, sql } = fixture();
  try {
    const input = subscription("expires");
    const id = await registerPushDevice(db, alice, input, 100, secret, now);
    assert.equal(await loadPushDevice(db, id, secret, now + 10001), null);
    await assert.rejects(registerPushDevice(db, alice, subscription("new"), 200, secret, now + 10001));
    assert.equal(sql.prepare("SELECT count(*) AS count FROM push_devices").get()!.count, 1);
    sql.prepare("DELETE FROM sessions WHERE token_hash = ?").run(alice.sessionHash);
    assert.equal(sql.prepare("SELECT count(*) AS count FROM push_devices").get()!.count, 0);
  } finally { sql.close(); }
});

test("a sealed subscription cannot be transplanted to a different account or decrypted with another key", async () => {
  const { db, sql } = fixture();
  try {
    const id = await registerPushDevice(db, alice, subscription("bound"), 100, secret, now);
    await assert.rejects(loadPushDevice(db, id, "b".repeat(64), now), /Device subscription is unavailable/);
    sql.prepare("UPDATE push_devices SET username = ?, session_hash = ? WHERE id = ?").run(bob.username, bob.sessionHash, id);
    await assert.rejects(loadPushDevice(db, id, secret, now), /Device subscription is unavailable/);
  } finally { sql.close(); }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { generateVAPIDKeys } from "web-push";
import { sqliteD1 } from "./sqlite-d1.ts";
import { dispatchReplies, type DispatchServices, type ReplyPushPayload } from "../lib/push-dispatch.ts";
import { registerPushDevice } from "../lib/push-devices.ts";
import type { Item } from "../lib/hn.ts";
import type { PushDelivery } from "../lib/web-push.ts";

const secret = "a".repeat(64), start = 1800000000000;
const alice = { username: "alice", sessionHash: "a".repeat(64) };
const bob = { username: "bob", sessionHash: "b".repeat(64) };
const reply = (id: number, parent = 10, by = "eve"): Item => ({ id, type: "comment", parent, by, time: start / 1000, text: "<p>A &amp; B</p>" });
async function fixture() {
  const { sql, db } = sqliteD1();
  let now = start, max = 100;
  for (const owner of [alice, bob]) sql.prepare("INSERT INTO sessions VALUES (?,?,?,?)").run(owner.sessionHash, owner.username, "fixture", now + 604800000);
  const input = { endpoint: "https://fcm.googleapis.com/fcm/send/fixture", keys: {
    p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString("base64url"),
  } };
  const device = await registerPushDevice(db, alice, input, 100, secret, now);
  const items = new Map<number, Item | null>([[10, { id: 10, type: "story", by: "alice", time: start / 1000 }],
    [20, { id: 20, type: "story", by: "bob", time: start / 1000 }]]);
  const sent: ReplyPushPayload[] = [];
  let outcome: PushDelivery = { kind: "accepted" }, requests = 0;
  const services: DispatchServices = {
    async maxItem() { requests++; return max; },
    async item(id) { requests++; return items.has(id) ? items.get(id)! : { id, type: "story", by: "other", time: start / 1000 }; },
    async deliver(_, payload) { requests++; sent.push(payload); return outcome; },
  };
  return { sql, db, input, device, items, services, sent,
    max: (value: number) => { max = value; }, tick: (ms: number) => { now += ms; }, now: () => now,
    outcome: (value: PushDelivery) => { outcome = value; }, requests: () => requests,
    run: () => dispatchReplies(db, secret, services, () => now),
  };
}

test("discovery respects authorship, registration baselines and moderation without replaying alerts", async () => {
  const f = await fixture();
  try {
    await registerPushDevice(f.db, bob, { ...f.input, endpoint: "https://fcm.googleapis.com/fcm/send/bob" }, 105, secret, f.now());
    f.max(107);
    f.items.set(101, reply(101)); f.items.set(102, reply(102, 10, "alice"));
    f.items.set(103, { ...reply(103), deleted: true }); f.items.set(104, { ...reply(104), dead: true });
    f.items.set(105, reply(105, 20)); f.items.set(106, reply(106, 20, "bob")); f.items.set(107, reply(107, 20));
    assert.deepEqual(await f.run(), { busy: false, scanned: 7, accepted: 2, more: false });
    assert.deepEqual(f.sent.map(p => [p.owner, p.url]), [["alice", "/feed?post=101"], ["bob", "/feed?post=107"]]);
    assert.equal(f.sent[0].body, "A & B");
    assert.equal(f.sent[0].tag, "hacx-reply-101");
    assert.equal(f.sent[0].registered, start);
    await f.run(); assert.equal(f.sent.length, 2);
  } finally { f.sql.close(); }
});

test("temporarily missing replies and parents are retried after cursor advancement", async () => {
  const f = await fixture();
  try {
    f.max(102); f.items.set(101, null); f.items.set(102, reply(102, 30)); f.items.set(30, null);
    await f.run();
    assert.equal(f.sql.prepare("SELECT cursor FROM push_state").get()!.cursor, 102);
    assert.equal(f.sql.prepare("SELECT count(*) AS n FROM push_missing").get()!.n, 2);
    assert.equal(f.sent.length, 0);
    f.tick(60001); f.items.set(101, reply(101)); f.items.set(30, { id: 30, type: "comment", by: "alice", time: start / 1000 });
    await f.run(); assert.equal(f.sent.length, 2);
    assert.equal(f.sql.prepare("SELECT count(*) AS n FROM push_missing").get()!.n, 0);
    await f.run(); assert.equal(f.sent.length, 2);
  } finally { f.sql.close(); }
});

test("upstream failure and failed outbox commits leave discovery resumable", async () => {
  const f = await fixture();
  try {
    f.max(102); f.items.set(101, reply(101)); f.items.set(102, reply(102));
    const read = f.services.item;
    f.services.item = async id => { if (id === 102) throw new Error("fixture offline"); return read(id); };
    await assert.rejects(f.run(), /fixture offline/);
    assert.equal(f.sql.prepare("SELECT cursor FROM push_state").get()!.cursor, 0);
    f.services.item = read;
    f.sql.exec("CREATE TRIGGER reject_enqueue BEFORE INSERT ON push_outbox BEGIN SELECT RAISE(ABORT, 'fixture write'); END");
    await assert.rejects(f.run(), /fixture write/);
    assert.equal(f.sql.prepare("SELECT cursor FROM push_state").get()!.cursor, 0);
    assert.equal(f.sql.prepare("SELECT count(*) AS n FROM push_outbox").get()!.n, 0);
    f.sql.exec("DROP TRIGGER reject_enqueue");
    await f.run(); assert.equal(f.sent.length, 2);
  } finally { f.sql.close(); }
});

test("live and superseded leases fence stale dispatchers without clearing their successor", async () => {
  const f = await fixture();
  try {
    f.sql.prepare("INSERT INTO push_state (id,lease,lease_until) VALUES ('replies','other',?)").run(start + 10000);
    assert.equal((await f.run()).busy, true); assert.equal(f.requests(), 0);
    f.tick(10001); f.max(101); f.items.set(101, reply(101));
    const read = f.services.item;
    f.services.item = async id => {
      f.sql.prepare("UPDATE push_state SET lease = 'successor',lease_until = ?").run(f.now() + 120000);
      return read(id);
    };
    await assert.rejects(f.run(), /lease expired/);
    const state = f.sql.prepare("SELECT cursor,lease FROM push_state").get()!;
    assert.equal(state.cursor, 0); assert.equal(state.lease, "successor"); assert.equal(f.sent.length, 0);
  } finally { f.sql.close(); }
});

test("transient delivery backs off; expired subscriptions are removed with their queued work", async () => {
  const f = await fixture();
  try {
    f.max(101); f.items.set(101, reply(101)); f.outcome({ kind: "retry", retryAt: start + 1000 });
    await f.run(); await f.run(); assert.equal(f.sent.length, 1);
    f.tick(60000); f.outcome({ kind: "expired" }); await f.run();
    assert.equal(f.sent.length, 2);
    assert.equal(f.sql.prepare("SELECT count(*) AS n FROM push_devices").get()!.n, 0);
    assert.equal(f.sql.prepare("SELECT count(*) AS n FROM push_outbox").get()!.n, 0);
  } finally { f.sql.close(); }
});

test("account rebinding prevents an old account's queued delivery", async () => {
  const f = await fixture();
  try {
    f.max(101); f.items.set(101, reply(101)); f.outcome({ kind: "retry", retryAt: start + 60000 }); await f.run();
    await registerPushDevice(f.db, bob, f.input, 101, secret, f.now() + 1);
    f.tick(60001); await f.run();
    assert.equal(f.sent.length, 1);
    assert.equal(f.sql.prepare("SELECT count(*) AS n FROM push_outbox").get()!.n, 0);
  } finally { f.sql.close(); }
});

test("registration rewinds and fences a concurrent scan that passed the new device's baseline", async () => {
  const f = await fixture();
  try {
    f.max(112); f.items.set(106, reply(106, 20)); await f.run();
    f.sql.prepare("UPDATE push_state SET lease = 'in-flight',lease_until = ?").run(f.now() + 120000);
    await registerPushDevice(f.db, bob, { ...f.input, endpoint: "https://fcm.googleapis.com/fcm/send/late" }, 105, secret, f.now() + 1);
    const state = f.sql.prepare("SELECT cursor,lease FROM push_state").get()!;
    assert.equal(state.cursor, 105); assert.equal(state.lease, null);
    await f.run(); assert.equal(f.sent.length, 1); assert.equal(f.sent[0].owner, "bob");
    assert.equal(f.sent[0].url, "/feed?post=106");
  } finally { f.sql.close(); }
});

test("ownership changed during subscription decryption is checked again before provider delivery", async () => {
  const f = await fixture();
  try {
    f.max(101); f.items.set(101, reply(101)); f.outcome({ kind: "retry", retryAt: start + 60000 }); await f.run();
    f.tick(60001);
    const prepare = f.db.prepare.bind(f.db);
    let rebound = false;
    f.db.prepare = query => {
      const statement = prepare(query);
      if (!query.startsWith("SELECT p.* FROM push_devices")) return statement;
      const bind = statement.bind.bind(statement);
      statement.bind = (...values) => {
        const bound = bind(...values), first = bound.first.bind(bound);
        bound.first = async <T = Record<string, unknown>>(column?: string): Promise<T | null> => {
          const row = column === undefined ? await first<T>() : await first<T>(column);
          if (!rebound) { rebound = true; await registerPushDevice(f.db, bob, f.input, 101, secret, f.now()); }
          return row;
        };
        return bound;
      };
      return statement;
    };
    await f.run();
    assert.equal(rebound, true); assert.equal(f.sent.length, 1);
  } finally { f.sql.close(); }
});

test("bounded batches resume and delayed deliveries recheck moderation", async () => {
  const f = await fixture();
  try {
    f.max(130); f.items.set(101, reply(101)); f.outcome({ kind: "retry", retryAt: start + 60000 });
    const first = await f.run(); assert.equal(first.scanned, 12); assert.equal(first.more, true);
    const second = await f.run(); assert.equal(second.scanned, 12); assert.equal(second.more, true);
    const third = await f.run(); assert.equal(third.scanned, 6); assert.equal(third.more, false);
    f.tick(60001); f.items.set(101, null); await f.run();
    assert.equal(f.sent.length, 1);
    assert.equal(f.sql.prepare("SELECT status FROM push_outbox").get()!.status, "pending");
    f.tick(120001); f.items.set(101, { ...reply(101), dead: true }); await f.run();
    assert.equal(f.sql.prepare("SELECT status FROM push_outbox").get()!.status, "dropped");
  } finally { f.sql.close(); }
});

test("uncertain persistence retries the same job with a stable notification tag", async () => {
  const f = await fixture();
  try {
    f.max(101); f.items.set(101, reply(101));
    f.sql.exec("CREATE TRIGGER lose_receipt BEFORE UPDATE ON push_outbox WHEN NEW.status = 'accepted' BEGIN SELECT RAISE(ABORT, 'receipt lost'); END");
    await assert.rejects(f.run(), /receipt lost/);
    f.sql.exec("DROP TRIGGER lose_receipt"); await f.run();
    assert.equal(f.sent.length, 2); assert.equal(f.sent[0].tag, f.sent[1].tag);
    assert.equal(f.sql.prepare("SELECT count(*) AS n FROM push_outbox").get()!.n, 1);
    await f.run(); assert.equal(f.sent.length, 2);
  } finally { f.sql.close(); }
});

test("session expiry purges push credentials and queued work without fetching HN", async () => {
  const f = await fixture();
  try {
    f.max(101); f.items.set(101, reply(101)); f.outcome({ kind: "retry", retryAt: start + 60000 }); await f.run();
    f.sql.prepare("UPDATE sessions SET expires = ?").run(f.now());
    const requests = f.requests(); await f.run();
    assert.equal(f.requests(), requests);
    assert.equal(f.sql.prepare("SELECT count(*) AS n FROM push_devices").get()!.n, 0);
    assert.equal(f.sql.prepare("SELECT count(*) AS n FROM push_outbox").get()!.n, 0);
    assert.equal(f.sql.prepare("SELECT checked FROM push_state").get()!.checked, f.now());
  } finally { f.sql.close(); }
});

test("fresh scans, retries and old queued jobs fit the 50-request free-plan budget", async () => {
  const f = await fixture();
  try {
    f.sql.prepare("INSERT INTO push_state (id,cursor) VALUES ('replies',200)").run();
    for (let id = 180; id < 184; id++) f.sql.prepare("INSERT INTO push_missing VALUES (?,?,?,0)").run(id, start, start);
    for (let id = 150; id < 154; id++) f.sql.prepare("INSERT INTO push_outbox (device,reply,username,session_hash,created,due) VALUES (?,?,'alice',?,?,?)")
      .run(f.device, id, alice.sessionHash, start, start);
    for (const id of [...Array.from({ length: 12 }, (_, i) => 201 + i), 180, 181, 182, 183, 150, 151, 152, 153]) {
      f.items.set(id, reply(id, id + 1000)); f.items.set(id + 1000, { id: id + 1000, type: "story", by: "alice", time: start / 1000 });
    }
    f.max(212); await f.run();
    assert.equal(f.requests(), 45); assert.equal(f.sent.length, 4);
  } finally { f.sql.close(); }
});

test("same-session key rotation removes older queued work instead of reporting a permanent backlog", async () => {
  const f = await fixture();
  try {
    f.max(101); f.items.set(101, reply(101)); f.outcome({ kind: "retry", retryAt: start + 60000 }); await f.run();
    f.tick(1);
    await registerPushDevice(f.db, alice, { ...f.input, keys: {
      p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString("base64url"),
    } }, 101, secret, f.now());
    f.tick(60000);
    assert.equal((await f.run()).more, false);
    assert.equal(f.sent.length, 1);
    assert.equal(f.sql.prepare("SELECT count(*) AS n FROM push_outbox").get()!.n, 0);
  } finally { f.sql.close(); }
});

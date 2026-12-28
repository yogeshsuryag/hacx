import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptConnection, endConnection, getConnection, getConversation,
  listConnections, readConnection, requestConnection, sendMessage,
} from "../lib/connections.ts";
import { sqliteD1 } from "./sqlite-d1.ts";

function setup() {
  const { sql, db } = sqliteD1();
  const optIn = (username: string) =>
    sql.prepare(`INSERT OR REPLACE INTO find_profiles
      (username, updated, role, company, headline, looking_for, topics, stages, location, url)
      VALUES (?, ?, 'Builder', 'Acme', 'Building systems', 'Founders', '["AI"]', '["Seed"]', 'SF', 'https://example.com')`)
      .run(username, Date.now());
  const blockInNotes = (owner: string, peer: string) =>
    sql.prepare("INSERT INTO note_blocks (owner, peer) VALUES (?, ?)").run(owner, peer);
  return { sql, db, optIn, blockInNotes };
}

test("consent, username limits, idempotency, and pending cap", async () => {
  const { db, optIn } = setup();
  const longUser = "user_name-1234567890123456789012"; // 32 chars
  assert.equal(longUser.length, 32);
  optIn("bob");
  optIn(longUser);

  // Initiator need not opt in; recipient must opt in.
  await assert.rejects(requestConnection(db, "alice", "unlisted", "hi"), /Unable/);
  await assert.rejects(requestConnection(db, "alice", "alice", "hi"), /Invalid/);
  await assert.rejects(requestConnection(db, "alice", "a".repeat(33), "hi"), /Invalid/);
  await assert.rejects(requestConnection(db, "alice", "bad!name", "hi"), /Invalid/);
  await assert.rejects(requestConnection(db, "alice", "bob", "hi", "not-a-uuid"), /Invalid/);
  for (const bad of [null, "", "   ", "a".repeat(361)])
    await assert.rejects(requestConnection(db, "alice", "bob", bad), /360/);

  const reqId = crypto.randomUUID();
  const sent = await requestConnection(db, "alice", "bob", "  hello bob  ", reqId);
  assert.equal(sent.id, reqId);
  assert.equal(sent.peer, "bob");
  assert.equal(sent.state, "sent");
  assert.equal(sent.intro, "hello bob");
  assert.equal(sent.startedBy, "alice");
  assert.equal(sent.unread, false);

  // Exact retry is idempotent; mismatched retry or reverse duplicate fails.
  assert.deepEqual(await requestConnection(db, "alice", "bob", "hello bob", reqId), sent);
  await assert.rejects(requestConnection(db, "alice", "bob", "changed", reqId), /changed/);
  await assert.rejects(requestConnection(db, "alice", longUser, "hello bob", reqId), /changed/);
  await assert.rejects(requestConnection(db, "mallory", "bob", "hello bob", reqId), /changed/);
  optIn("alice");
  await assert.rejects(requestConnection(db, "bob", "alice", "cross"), /Unable/);
  await assert.rejects(requestConnection(db, "alice", "bob", "dup"), /Unable/);

  const recv = await getConnection(db, "bob", sent.id);
  assert.equal(recv?.peer, "alice");
  assert.equal(recv?.state, "received");
  assert.equal(recv?.unread, true);
  assert.equal(await getConnection(db, "mallory", sent.id), null);
  assert.deepEqual(await listConnections(db, "mallory"), []);
  await assert.rejects(getConversation(db, "mallory", sent.id), /not found/);

  // 32-char username works and outgoing pending cap is 10.
  await requestConnection(db, "alice", longUser, "hi 32");
  for (let i = 0; i < 8; i++) {
    optIn(`peer${i}`);
    await requestConnection(db, "alice", `peer${i}`, `intro ${i}`);
  }
  optIn("peer_over");
  await assert.rejects(requestConnection(db, "alice", "peer_over", "one too many"), /limit/);
});

test("accept, idempotent messaging, pagination, and read cursor", async () => {
  const { db, optIn } = setup();
  optIn("bob");
  const pending = await requestConnection(db, "alice", "bob", "connect?");
  await assert.rejects(acceptConnection(db, "alice", pending.id), /changed/);
  await assert.rejects(acceptConnection(db, "mallory", pending.id), /changed/);
  await assert.rejects(sendMessage(db, "alice", pending.id, "too early", crypto.randomUUID()), /changed/);
  await assert.rejects(endConnection(db, "alice", pending.id, "disconnect"), /changed/);

  const accepted = await acceptConnection(db, "bob", pending.id);
  assert.equal(accepted.state, "connected");
  assert.equal(accepted.unread, false);
  assert.deepEqual(await acceptConnection(db, "bob", pending.id), accepted);
  await assert.rejects(acceptConnection(db, "alice", pending.id), /changed/);
  assert.equal((await getConnection(db, "alice", pending.id))?.unread, true);

  for (const bad of ["", "   ", "m".repeat(2001)])
    await assert.rejects(sendMessage(db, "alice", pending.id, bad, crypto.randomUUID()), /2000/);

  const m1Id = crypto.randomUUID();
  const afterM1 = await sendMessage(db, "alice", pending.id, "  first msg  ", m1Id);
  assert.equal(afterM1.lastText, "first msg");
  assert.equal(afterM1.unread, false);
  assert.equal((await getConnection(db, "bob", pending.id))?.unread, true);

  // Stale read cursor preserves unread; current cursor clears it.
  await assert.rejects(readConnection(db, "bob", pending.id, -1), /Invalid/);
  assert.equal((await readConnection(db, "bob", pending.id, afterM1.updated - 1)).unread, true);
  assert.equal((await readConnection(db, "bob", pending.id, afterM1.updated)).unread, false);

  // Send a newer message, then retry m1: must not revert updated or unread.
  const afterM2 = await sendMessage(db, "bob", pending.id, "second msg", crypto.randomUUID());
  assert.ok(afterM2.updated > afterM1.updated);
  assert.deepEqual(await sendMessage(db, "alice", pending.id, "first msg", m1Id), {
    ...afterM2,
    peer: "bob",
    unread: true,
  });
  await assert.rejects(sendMessage(db, "alice", pending.id, "tampered", m1Id), /changed/);
  await assert.rejects(sendMessage(db, "mallory", pending.id, "hi", crypto.randomUUID()), /changed/);

  // Insert 53 more messages (55 total) and verify ascending pages of 50 with before cursor.
  for (let i = 3; i <= 55; i++)
    await sendMessage(db, i % 2 ? "alice" : "bob", pending.id, `msg ${i}`, crypto.randomUUID());
  const page1 = await getConversation(db, "alice", pending.id);
  assert.equal(page1.messages.length, 50);
  assert.equal(page1.more, true);
  assert.equal(page1.messages[0].text, "msg 6");
  assert.equal(page1.messages[49].text, "msg 55");
  const page2 = await getConversation(db, "alice", pending.id, page1.messages[0].id);
  assert.equal(page2.messages.length, 5);
  assert.equal(page2.more, false);
  assert.equal(page2.messages[0].text, "first msg");
  assert.equal(page2.messages[4].text, "msg 5");
  await assert.rejects(getConversation(db, "alice", pending.id, 0), /Invalid/);
});

test("withdraw, decline cooldown, disconnect, and bidirectional blocks including note_blocks", async () => {
  const { db, optIn, blockInNotes } = setup();
  optIn("alice");
  optIn("bob");
  optIn("carol");
  optIn("dave");

  // Withdraw only by requester while pending.
  const wReq = await requestConnection(db, "alice", "bob", "hi");
  await assert.rejects(endConnection(db, "bob", wReq.id, "withdraw"), /changed/);
  await endConnection(db, "alice", wReq.id, "withdraw");
  assert.equal(await getConnection(db, "alice", wReq.id), null);
  await assert.rejects(acceptConnection(db, "bob", wReq.id), /changed/);

  // Decline adds 30-day cooldown for requester->recipient only.
  const dReq = await requestConnection(db, "alice", "bob", "hi again");
  await assert.rejects(endConnection(db, "alice", dReq.id, "decline"), /changed/);
  await endConnection(db, "bob", dReq.id, "decline");
  await assert.rejects(requestConnection(db, "alice", "bob", "too soon"), /Unable/);
  const rev = await requestConnection(db, "bob", "alice", "reversed ok");
  await acceptConnection(db, "alice", rev.id);
  await sendMessage(db, "alice", rev.id, "hello", crypto.randomUUID());
  await endConnection(db, "bob", rev.id, "disconnect");
  assert.equal(await getConnection(db, "alice", rev.id), null);

  // Connection block prevents future requests in either direction.
  const bReq = await requestConnection(db, "bob", "carol", "hey");
  await endConnection(db, "carol", bReq.id, "block");
  await assert.rejects(requestConnection(db, "bob", "carol", "retry"), /Unable/);
  await assert.rejects(requestConnection(db, "carol", "bob", "reverse"), /Unable/);

  // note_blocks prevents new requests, accepting pending requests, and messaging connected pairs.
  blockInNotes("dave", "alice");
  await assert.rejects(requestConnection(db, "alice", "dave", "hi"), /Unable/);
  await assert.rejects(requestConnection(db, "dave", "alice", "hi"), /Unable/);

  const pendingNoteBlock = await requestConnection(db, "carol", "dave", "before note block");
  blockInNotes("dave", "carol");
  await assert.rejects(acceptConnection(db, "dave", pendingNoteBlock.id), /changed/);
  await assert.rejects(requestConnection(db, "carol", "dave", "before note block", pendingNoteBlock.id), /Unable/);

  optIn("eve");
  const live = await requestConnection(db, "dave", "eve", "hi eve");
  await acceptConnection(db, "eve", live.id);
  blockInNotes("eve", "dave");
  await assert.rejects(sendMessage(db, "dave", live.id, "blocked", crypto.randomUUID()), /changed/);
  await assert.rejects(sendMessage(db, "eve", live.id, "blocked", crypto.randomUUID()), /changed/);
  // Users can still disconnect after a note_blocks entry.
  await endConnection(db, "dave", live.id, "disconnect");
  assert.equal(await getConnection(db, "eve", live.id), null);
});

test("withdrawals cannot bypass the rolling daily introduction limit", async () => {
  const { db, optIn } = setup();
  optIn("bob");
  for (let n = 0; n < 20; n++) {
    const invite = await requestConnection(db, "alice", "bob", "Intro " + n);
    await endConnection(db, "alice", invite.id, "withdraw");
  }
  await assert.rejects(requestConnection(db, "alice", "bob", "Again"), /limit/);
});

test("blocks hide connection reads, messages, and read mutations in both directions", async () => {
  const { sql, db, optIn, blockInNotes } = setup();
  optIn("bob");
  optIn("carol");

  const ab = await requestConnection(db, "alice", "bob", "secret intro");
  await acceptConnection(db, "bob", ab.id);
  await sendMessage(db, "alice", ab.id, "secret message", crypto.randomUUID());

  const ac = await requestConnection(db, "alice", "carol", "other intro");
  await acceptConnection(db, "carol", ac.id);
  await sendMessage(db, "alice", ac.id, "other message", crypto.randomUUID());

  blockInNotes("bob", "alice");
  assert.deepEqual((await listConnections(db, "alice")).map(c => c.id), [ac.id]);
  assert.deepEqual((await listConnections(db, "bob")).map(c => c.id), []);
  assert.equal(await getConnection(db, "alice", ab.id), null);
  assert.equal(await getConnection(db, "bob", ab.id), null);
  await assert.rejects(getConversation(db, "alice", ab.id), /not found/);
  await assert.rejects(getConversation(db, "bob", ab.id), /not found/);
  await assert.rejects(readConnection(db, "bob", ab.id, Number.MAX_SAFE_INTEGER), /changed/);
  const bobUnread = sql.prepare("SELECT recipient_unread FROM connections WHERE id = ?").get(ab.id) as { recipient_unread: number };
  assert.equal(bobUnread.recipient_unread, 1);

  sql.prepare("INSERT INTO connection_blocks (owner, peer) VALUES (?, ?)").run("alice", "carol");
  assert.deepEqual(await listConnections(db, "alice"), []);
  assert.deepEqual(await listConnections(db, "carol"), []);
  assert.equal(await getConnection(db, "carol", ac.id), null);
  await assert.rejects(getConversation(db, "carol", ac.id), /not found/);
});

test("UUID canonicalization prevents case-variant duplicates and keeps cooldowns monotonic", async () => {
  const { sql, db, optIn } = setup();
  optIn("bob");
  const reqId = "550e8400-e29b-41d4-a716-446655440000";
  const upperReqId = reqId.toUpperCase();

  const sent = await requestConnection(db, "alice", "bob", "hello", upperReqId);
  assert.equal(sent.id, reqId);
  assert.deepEqual(await requestConnection(db, "alice", "bob", "hello", reqId), sent);
  await assert.rejects(requestConnection(db, "alice", "bob", "different", reqId), /changed/);

  const accepted = await acceptConnection(db, "bob", upperReqId);
  assert.equal(accepted.state, "connected");
  const msgReq = "660e8400-e29b-41d4-a716-446655440000";
  await sendMessage(db, "alice", upperReqId, "once only", msgReq.toUpperCase());
  await sendMessage(db, "alice", reqId, "once only", msgReq);
  await assert.rejects(sendMessage(db, "alice", reqId, "tampered", msgReq.toUpperCase()), /changed/);
  const thread = await getConversation(db, "alice", upperReqId);
  assert.equal(thread.messages.length, 1);
  assert.equal(thread.messages[0].text, "once only");

  // Declining when a longer cooldown already exists must not shorten it.
  optIn("carol");
  const futureUntil = Date.now() + 90 * 86400000;
  sql.prepare("INSERT INTO connection_cooldowns (requester, recipient, until) VALUES (?, ?, ?)").run("alice", "carol", futureUntil);
  sql.prepare("INSERT INTO connections (id, requester, recipient, pair_low, pair_high, intro, state, updated) VALUES (?, 'alice', 'carol', 'alice', 'carol', 'hi', 'pending', ?)").run("770e8400-e29b-41d4-a716-446655440000", Date.now());
  await endConnection(db, "carol", "770E8400-E29B-41D4-A716-446655440000", "decline");
  const row = sql.prepare("SELECT until FROM connection_cooldowns WHERE requester = 'alice' AND recipient = 'carol'").get() as { until: number };
  assert.equal(row.until, futureUntil);
});

test("requestConnection reports conflict when a concurrent receipt mismatches", async () => {
  const { sql, db, optIn } = setup();
  optIn("bob");
  const reqId = crypto.randomUUID();
  const wrapped = {
    prepare: (query: string) => db.prepare(query),
    async batch(statements: Parameters<D1Database["batch"]>[0]) {
      // Simulate another caller claiming the same requestId with a different owner before our batch runs.
      sql.prepare("INSERT OR IGNORE INTO connection_requests (id, owner, peer, fingerprint, created) VALUES (?, ?, ?, ?, ?)")
        .run(reqId, "mallory", "bob", "other-fingerprint", Date.now());
      return db.batch(statements);
    },
  } as unknown as D1Database;
  await assert.rejects(requestConnection(wrapped, "alice", "bob", "hello", reqId), /changed/);
});

test("getConversation returns requestId only to the author for retry reconciliation", async () => {
  const { db, optIn } = setup();
  optIn("bob");
  const conn = await requestConnection(db, "alice", "bob", "hi");
  await acceptConnection(db, "bob", conn.id);

  const aliceReq = crypto.randomUUID().toUpperCase();
  const aliceCanonical = aliceReq.toLowerCase();
  const bobReq = crypto.randomUUID();

  // Simulate a lost response after the server persisted Alice's message.
  await sendMessage(db, "alice", conn.id, "did this land?", aliceReq);
  const reconciled = await getConversation(db, "alice", conn.id);
  const found = reconciled.messages.find(m => m.by === "alice" && m.requestId === aliceCanonical);
  assert.ok(found);
  assert.equal(found.text, "did this land?");

  // Retrying with the same requestId stays deduplicated and preserves the message receipt.
  await sendMessage(db, "alice", conn.id, "did this land?", aliceCanonical);
  await sendMessage(db, "bob", conn.id, "yes, got it", bobReq);

  const aliceView = await getConversation(db, "alice", conn.id);
  assert.equal(aliceView.messages.length, 2);
  assert.equal(aliceView.messages[0].id, found.id);
  assert.equal(aliceView.messages[0].at, found.at);
  assert.equal(aliceView.messages[0].requestId, aliceCanonical);
  assert.equal("requestId" in aliceView.messages[1], false);
  assert.equal(aliceView.messages[1].requestId, undefined);

  const bobView = await getConversation(db, "bob", conn.id);
  assert.equal(bobView.messages.length, 2);
  assert.equal("requestId" in bobView.messages[0], false);
  assert.equal(bobView.messages[0].requestId, undefined);
  assert.equal(bobView.messages[1].requestId, bobReq);

  // Older cursor pages keep the same author-only requestId boundary.
  for (let i = 0; i < 50; i++)
    await sendMessage(db, i % 2 ? "alice" : "bob", conn.id, `later ${i}`, crypto.randomUUID());
  const latestForBob = await getConversation(db, "bob", conn.id);
  assert.equal(latestForBob.more, true);
  for (const m of latestForBob.messages) {
    if (m.by === "bob") assert.equal(typeof m.requestId, "string");
    else assert.equal("requestId" in m, false);
  }
  const olderForBob = await getConversation(db, "bob", conn.id, latestForBob.messages[0].id);
  assert.equal(olderForBob.messages.length, 2);
  assert.equal("requestId" in olderForBob.messages[0], false);
  assert.equal(olderForBob.messages[1].requestId, bobReq);
  const olderForAlice = await getConversation(db, "alice", conn.id, latestForBob.messages[0].id);
  assert.equal(olderForAlice.messages[0].requestId, aliceCanonical);
  assert.equal("requestId" in olderForAlice.messages[1], false);
});

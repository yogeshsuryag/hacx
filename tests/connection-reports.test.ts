import assert from "node:assert/strict";
import test from "node:test";
import { acceptConnection, endConnection, requestConnection, sendMessage } from "../lib/connections.ts";
import {
  REPORT_DETAILS_MAX, REPORT_EXCERPT_MAX, REPORTS_PER_CONNECTION_DAY, REPORTS_PER_DAY, submitConnectionReport,
} from "../lib/connection-reports.ts";
import { sqliteD1 } from "./sqlite-d1.ts";

function setup() {
  const { sql, db } = sqliteD1();
  const optIn = (u: string) => sql.prepare(
    `INSERT OR REPLACE INTO find_profiles (username, updated, role, company, headline, looking_for, topics, stages, location, url)
     VALUES (?, ?, 'Builder', 'Acme', 'Building', 'Peers', '["AI"]', '["Seed"]', 'SF', 'https://example.com')`,
  ).run(u, Date.now());
  return { sql, db, optIn };
}

test("participant-only, incoming-only authorization, bounds, permission, timestamps and idempotency", async () => {
  const { sql, db, optIn } = setup();
  const now = 1_700_000_000_000;
  optIn("bob"); optIn("carol");
  const ab = await requestConnection(db, "alice", "bob", "intro from alice");
  await acceptConnection(db, "bob", ab.id);
  await sendMessage(db, "alice", ab.id, "x".repeat(REPORT_EXCERPT_MAX + 50), crypto.randomUUID());
  await sendMessage(db, "bob", ab.id, "reply from bob", crypto.randomUUID());
  const aliceMsg = sql.prepare("SELECT id FROM connection_messages WHERE connection_id = ? AND author = 'alice'").get(ab.id) as { id: number };
  const bobMsg = sql.prepare("SELECT id FROM connection_messages WHERE connection_id = ? AND author = 'bob'").get(ab.id) as { id: number };
  const ac = await requestConnection(db, "alice", "carol", "other intro");

  await assert.rejects(submitConnectionReport(db, "carol", { id: ab.id, reason: "spam", requestId: crypto.randomUUID() }, now), /not found/i);
  await assert.rejects(submitConnectionReport(db, "bob", { id: ab.id, reason: "harassment", includeMessage: false, messageId: aliceMsg.id, requestId: crypto.randomUUID() }, now), /sharing/i);
  await assert.rejects(submitConnectionReport(db, "carol", { id: ac.id, reason: "spam", includeMessage: true, messageId: aliceMsg.id, requestId: crypto.randomUUID() }, now), /not found/i);
  await assert.rejects(submitConnectionReport(db, "bob", { id: ab.id, reason: "spam", includeMessage: true, includeIntro: true, messageId: aliceMsg.id, requestId: crypto.randomUUID() }, now), /one message/i);
  await assert.rejects(submitConnectionReport(db, "bob", { id: ab.id, reason: "bad", requestId: crypto.randomUUID() }, now), /reason/i);
  await assert.rejects(submitConnectionReport(db, "bob", { id: ab.id, reason: "other", details: "a".repeat(REPORT_DETAILS_MAX + 1), requestId: crypto.randomUUID() }, now), /500/);

  // Only incoming messages and incoming introductions can be included as excerpts.
  await assert.rejects(submitConnectionReport(db, "alice", { id: ab.id, reason: "spam", includeMessage: true, includeIntro: true, requestId: crypto.randomUUID() }, now), /incoming introduction/i);
  await assert.rejects(submitConnectionReport(db, "alice", { id: ac.id, reason: "spam", includeMessage: true, includeIntro: true, requestId: crypto.randomUUID() }, now), /incoming introduction/i);
  await assert.rejects(submitConnectionReport(db, "alice", { id: ab.id, reason: "harassment", includeMessage: true, messageId: aliceMsg.id, requestId: crypto.randomUUID() }, now), /incoming message/i);
  await assert.rejects(submitConnectionReport(db, "bob", { id: ab.id, reason: "harassment", includeMessage: true, messageId: bobMsg.id, requestId: crypto.randomUUID() }, now), /incoming message/i);

  const noMsg = await submitConnectionReport(db, "bob", { id: ab.id, reason: "spam", details: "  unsolicited  ", requestId: crypto.randomUUID() }, now);
  assert.equal(noMsg.includesMessage, false);
  assert.equal(noMsg.created, now);
  assert.deepEqual(
    { ...(sql.prepare("SELECT reported_user, details, message_id, message_kind, message_excerpt, created FROM connection_reports WHERE id = ?").get(noMsg.id) as Record<string, unknown>) },
    { reported_user: "alice", details: "unsolicited", message_id: null, message_kind: null, message_excerpt: null, created: now },
  );

  const reqId = crypto.randomUUID();
  const withMsg = await submitConnectionReport(db, "bob", { id: ab.id, reason: "harassment", includeMessage: true, messageId: aliceMsg.id, requestId: reqId }, now + 1);
  assert.equal(withMsg.includesMessage, true);
  assert.equal(withMsg.messageId, aliceMsg.id);
  assert.equal(withMsg.created, now + 1);
  assert.deepEqual(
    { ...(sql.prepare("SELECT length(message_excerpt) AS len, message_kind FROM connection_reports WHERE id = ?").get(withMsg.id) as Record<string, unknown>) },
    { len: REPORT_EXCERPT_MAX, message_kind: "message" },
  );
  assert.deepEqual(await submitConnectionReport(db, "bob", { id: ab.id, reason: "harassment", includeMessage: true, messageId: aliceMsg.id, requestId: reqId }, now + 999), withMsg);
  await assert.rejects(submitConnectionReport(db, "bob", { id: ab.id, reason: "scam", requestId: reqId }, now + 2), /changed/);
  await assert.rejects(submitConnectionReport(db, "alice", { id: ab.id, reason: "harassment", includeMessage: true, messageId: aliceMsg.id, requestId: reqId }, now + 2), /changed/);
});

test("rate limits, note_blocks compatibility, surviving block deletion and no archived disclosure", async () => {
  const { sql, db, optIn } = setup();
  const base = Date.now();
  optIn("target0");
  const c0 = await requestConnection(db, "reporter", "target0", "first intro");
  sql.prepare("INSERT INTO note_blocks (owner, peer) VALUES ('target0', 'reporter')").run();

  const intro = await submitConnectionReport(db, "target0", { id: c0.id, reason: "scam", includeMessage: true, includeIntro: true, requestId: crypto.randomUUID() }, base);
  assert.equal(intro.includesMessage, true);
  assert.deepEqual(
    { ...(sql.prepare("SELECT reported_user, message_kind, message_excerpt FROM connection_reports WHERE id = ?").get(intro.id) as Record<string, unknown>) },
    { reported_user: "reporter", message_kind: "intro", message_excerpt: "first intro" },
  );
  for (let i = 0; i < REPORTS_PER_CONNECTION_DAY; i++)
    await submitConnectionReport(db, "reporter", { id: c0.id, reason: "spam", requestId: crypto.randomUUID() }, base + i);
  await assert.rejects(submitConnectionReport(db, "reporter", { id: c0.id, reason: "spam", requestId: crypto.randomUUID() }, base + 10), /limit/i);

  const missingId = crypto.randomUUID();
  await endConnection(db, "reporter", c0.id, "block");
  assert.equal((sql.prepare("SELECT count(*) AS n FROM connection_blocks WHERE owner = 'reporter' AND peer = 'target0'").get() as { n: number }).n, 1);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM note_blocks WHERE owner = 'target0' AND peer = 'reporter'").get() as { n: number }).n, 1);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM connection_reports WHERE connection_id = ?").get(c0.id) as { n: number }).n, REPORTS_PER_CONNECTION_DAY + 1);

  // Deleted/archived connections fail identically to nonexistent connections.
  await assert.rejects(submitConnectionReport(db, "target0", { id: c0.id, reason: "scam", includeMessage: true, includeIntro: true, requestId: crypto.randomUUID() }, base + 20), (err: Error & { status?: number }) => err.status === 404 && /Connection not found\./.test(err.message));
  await assert.rejects(submitConnectionReport(db, "target0", { id: missingId, reason: "scam", includeMessage: true, includeIntro: true, requestId: crypto.randomUUID() }, base + 20), (err: Error & { status?: number }) => err.status === 404 && /Connection not found\./.test(err.message));

  for (let i = 1; i <= REPORTS_PER_DAY - REPORTS_PER_CONNECTION_DAY; i++) {
    optIn(`target${i}`);
    const conn = await requestConnection(db, "reporter", `target${i}`, `intro ${i}`);
    await submitConnectionReport(db, "reporter", { id: conn.id, reason: "spam", requestId: crypto.randomUUID() }, base + i);
  }
  optIn("target_over");
  const over = await requestConnection(db, "reporter", "target_over", "one over");
  await assert.rejects(submitConnectionReport(db, "reporter", { id: over.id, reason: "spam", requestId: crypto.randomUUID() }, base + 100), /limit/i);
  assert.equal((await submitConnectionReport(db, "reporter", { id: over.id, reason: "spam", requestId: crypto.randomUUID() }, base + 86_400_000 + 1000)).status, "open");
});

test("mixed-case UUID aliases canonicalize for reads, idempotency, auth, and limits", async () => {
  const { sql, db, optIn } = setup();
  const now = 1_700_000_000_000;
  const mixedCase = (id: string) => id.replace(/[a-f]/gi, (ch, i: number) => (i % 2 ? ch.toUpperCase() : ch.toLowerCase()));
  optIn("bob"); optIn("carol");
  const ab = await requestConnection(db, "alice", "bob", "intro from alice");
  await acceptConnection(db, "bob", ab.id);
  await sendMessage(db, "alice", ab.id, "incoming from alice", crypto.randomUUID());
  const aliceMsg = sql.prepare("SELECT id FROM connection_messages WHERE connection_id = ? AND author = 'alice'").get(ab.id) as { id: number };
  const connUpper = ab.id.toUpperCase();
  const connMixed = mixedCase(ab.id);

  // Authorization checks still apply on non-canonical connection UUIDs.
  await assert.rejects(submitConnectionReport(db, "carol", { id: connUpper, reason: "spam", requestId: crypto.randomUUID().toUpperCase() }, now), (err: Error & { status?: number }) => err.status === 404 && /not found/i.test(err.message));
  await assert.rejects(submitConnectionReport(db, "alice", { id: connMixed, reason: "spam", includeMessage: true, includeIntro: true, requestId: crypto.randomUUID().toUpperCase() }, now), /incoming introduction/i);
  await assert.rejects(submitConnectionReport(db, "alice", { id: connUpper, reason: "harassment", includeMessage: true, messageId: aliceMsg.id, requestId: crypto.randomUUID().toUpperCase() }, now), /incoming message/i);

  // First submission with uppercase/mixed-case IDs stores canonical lowercase UUIDs.
  const reqId1 = crypto.randomUUID();
  const first = await submitConnectionReport(db, "bob", {
    id: connUpper, reason: "harassment", details: "  repeat  ", includeMessage: true, messageId: aliceMsg.id, requestId: reqId1.toUpperCase(),
  }, now);
  assert.equal(first.id, reqId1.toLowerCase());
  assert.equal(first.connectionId, ab.id.toLowerCase());
  assert.deepEqual(
    { ...(sql.prepare("SELECT id, connection_id, reported_user, message_id FROM connection_reports WHERE id = ?").get(reqId1.toLowerCase()) as Record<string, unknown>) },
    { id: reqId1.toLowerCase(), connection_id: ab.id.toLowerCase(), reported_user: "alice", message_id: aliceMsg.id },
  );

  // Lowercase and mixed-case retries replay idempotently without duplicating rows.
  assert.deepEqual(await submitConnectionReport(db, "bob", {
    id: ab.id.toLowerCase(), reason: "harassment", details: "repeat", includeMessage: true, messageId: aliceMsg.id, requestId: reqId1.toLowerCase(),
  }, now + 50), first);
  assert.deepEqual(await submitConnectionReport(db, "bob", {
    id: connMixed, reason: "harassment", details: "repeat", includeMessage: true, messageId: aliceMsg.id, requestId: mixedCase(reqId1),
  }, now + 90), first);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM connection_reports WHERE connection_id = ?").get(ab.id) as { n: number }).n, 1);

  // Changed payload or reporter under a mixed-case requestId alias still conflicts (409).
  await assert.rejects(submitConnectionReport(db, "bob", {
    id: connMixed, reason: "scam", requestId: mixedCase(reqId1),
  }, now + 100), (err: Error & { status?: number }) => err.status === 409 && /changed/.test(err.message));
  await assert.rejects(submitConnectionReport(db, "alice", {
    id: ab.id.toLowerCase(), reason: "harassment", details: "repeat", includeMessage: true, messageId: aliceMsg.id, requestId: reqId1.toUpperCase(),
  }, now + 100), (err: Error & { status?: number }) => err.status === 409 && /changed/.test(err.message));

  // Lowercase first submission also replays and conflicts against uppercase/mixed-case aliases.
  const reqId2 = crypto.randomUUID();
  const second = await submitConnectionReport(db, "bob", { id: ab.id.toLowerCase(), reason: "spam", requestId: reqId2.toLowerCase() }, now + 10);
  assert.deepEqual(await submitConnectionReport(db, "bob", { id: connUpper, reason: "spam", requestId: reqId2.toUpperCase() }, now + 20), second);
  await assert.rejects(submitConnectionReport(db, "bob", { id: connUpper, reason: "other", requestId: reqId2.toUpperCase() }, now + 20), (err: Error & { status?: number }) => err.status === 409 && /changed/.test(err.message));

  // Mixed-case connection IDs share the same per-connection daily rate limit.
  const reqId3 = crypto.randomUUID();
  await submitConnectionReport(db, "bob", { id: connMixed, reason: "other", requestId: reqId3.toUpperCase() }, now + 30);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM connection_reports WHERE connection_id = ?").get(ab.id) as { n: number }).n, REPORTS_PER_CONNECTION_DAY);
  await assert.rejects(submitConnectionReport(db, "bob", { id: connUpper, reason: "spam", requestId: crypto.randomUUID().toUpperCase() }, now + 40), (err: Error & { status?: number }) => err.status === 429 && /limit/i.test(err.message));
});

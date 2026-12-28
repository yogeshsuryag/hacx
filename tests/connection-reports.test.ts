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

test("participant-only authorization, bounds, permission and idempotency", async () => {
  const { sql, db, optIn } = setup();
  optIn("bob"); optIn("carol");
  const ab = await requestConnection(db, "alice", "bob", "intro from alice");
  await acceptConnection(db, "bob", ab.id);
  await sendMessage(db, "alice", ab.id, "x".repeat(REPORT_EXCERPT_MAX + 50), crypto.randomUUID());
  const msg = sql.prepare("SELECT id FROM connection_messages WHERE connection_id = ?").get(ab.id) as { id: number };
  const ac = await requestConnection(db, "alice", "carol", "other intro");

  await assert.rejects(submitConnectionReport(db, "carol", { id: ab.id, reason: "spam", requestId: crypto.randomUUID() }), /not found/i);
  await assert.rejects(submitConnectionReport(db, "bob", { id: ab.id, reason: "harassment", includeMessage: false, messageId: msg.id, requestId: crypto.randomUUID() }), /sharing/i);
  await assert.rejects(submitConnectionReport(db, "carol", { id: ac.id, reason: "spam", includeMessage: true, messageId: msg.id, requestId: crypto.randomUUID() }), /not found/i);
  await assert.rejects(submitConnectionReport(db, "bob", { id: ab.id, reason: "spam", includeMessage: true, includeIntro: true, messageId: msg.id, requestId: crypto.randomUUID() }), /one message/i);
  await assert.rejects(submitConnectionReport(db, "bob", { id: ab.id, reason: "bad", requestId: crypto.randomUUID() }), /reason/i);
  await assert.rejects(submitConnectionReport(db, "bob", { id: ab.id, reason: "other", details: "a".repeat(REPORT_DETAILS_MAX + 1), requestId: crypto.randomUUID() }), /500/);

  const noMsg = await submitConnectionReport(db, "bob", { id: ab.id, reason: "spam", details: "  unsolicited  ", requestId: crypto.randomUUID() });
  assert.equal(noMsg.includesMessage, false);
  assert.deepEqual(
    { ...(sql.prepare("SELECT reported_user, details, message_id, message_kind, message_excerpt FROM connection_reports WHERE id = ?").get(noMsg.id) as Record<string, unknown>) },
    { reported_user: "alice", details: "unsolicited", message_id: null, message_kind: null, message_excerpt: null },
  );

  const reqId = crypto.randomUUID();
  const withMsg = await submitConnectionReport(db, "bob", { id: ab.id, reason: "harassment", includeMessage: true, messageId: msg.id, requestId: reqId });
  assert.equal(withMsg.includesMessage, true);
  assert.equal(withMsg.messageId, msg.id);
  assert.deepEqual(
    { ...(sql.prepare("SELECT length(message_excerpt) AS len, message_kind FROM connection_reports WHERE id = ?").get(withMsg.id) as Record<string, unknown>) },
    { len: REPORT_EXCERPT_MAX, message_kind: "message" },
  );
  assert.deepEqual(await submitConnectionReport(db, "bob", { id: ab.id, reason: "harassment", includeMessage: true, messageId: msg.id, requestId: reqId }), withMsg);
  await assert.rejects(submitConnectionReport(db, "bob", { id: ab.id, reason: "scam", requestId: reqId }), /changed/);
  await assert.rejects(submitConnectionReport(db, "alice", { id: ab.id, reason: "harassment", includeMessage: true, messageId: msg.id, requestId: reqId }), /changed/);
});

test("rate limits, note_blocks compatibility, and surviving block deletion", async () => {
  const { sql, db, optIn } = setup();
  const base = Date.now();
  optIn("target0");
  const c0 = await requestConnection(db, "reporter", "target0", "first intro");
  sql.prepare("INSERT INTO note_blocks (owner, peer) VALUES ('target0', 'reporter')").run();

  const intro = await submitConnectionReport(db, "reporter", { id: c0.id, reason: "scam", includeMessage: true, includeIntro: true, requestId: crypto.randomUUID() }, base);
  assert.equal(intro.includesMessage, true);
  for (let i = 1; i < REPORTS_PER_CONNECTION_DAY; i++)
    await submitConnectionReport(db, "reporter", { id: c0.id, reason: "spam", requestId: crypto.randomUUID() }, base + i);
  await assert.rejects(submitConnectionReport(db, "reporter", { id: c0.id, reason: "spam", requestId: crypto.randomUUID() }, base + 10), /limit/i);

  await endConnection(db, "reporter", c0.id, "block");
  assert.equal((sql.prepare("SELECT count(*) AS n FROM connection_blocks WHERE owner = 'reporter' AND peer = 'target0'").get() as { n: number }).n, 1);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM note_blocks WHERE owner = 'target0' AND peer = 'reporter'").get() as { n: number }).n, 1);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM connection_reports WHERE connection_id = ?").get(c0.id) as { n: number }).n, REPORTS_PER_CONNECTION_DAY);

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

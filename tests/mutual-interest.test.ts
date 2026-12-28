import assert from "node:assert/strict";
import test from "node:test";
import {
  ACTIVE_INTEREST_LIMIT, DAILY_INTEREST_LIMIT, expressInterest,
  getInterest, listInterests, MutualInterestError, revokeInterest,
} from "../lib/mutual-interest.ts";
import { sqliteD1 } from "./sqlite-d1.ts";

function setup() {
  const { sql, db: raw } = sqliteD1();
  // Match Cloudflare D1's single-writer transaction serialization so concurrent tests
  // exercise atomic SQL guards instead of colliding on node:sqlite's shared connection.
  let queue: Promise<unknown> = Promise.resolve();
  const db = {
    prepare: raw.prepare.bind(raw),
    batch: <T>(statements: Parameters<D1Database["batch"]>[0]) => {
      const next = queue.then(() => raw.batch<T>(statements));
      queue = next.catch(() => undefined);
      return next;
    },
  } as D1Database;
  const optIn = (username: string) =>
    sql.prepare(`INSERT INTO find_profiles
      (username, updated, role, company, headline, looking_for, topics, stages, location, url)
      VALUES (?, ?, 'Builder', 'Acme', 'Building systems', 'Founders', '["AI"]', '["Seed"]', 'SF', '')
      ON CONFLICT(username) DO UPDATE SET updated = excluded.updated`)
      .run(username, Date.now());
  const removeListing = (username: string) => sql.prepare("DELETE FROM find_profiles WHERE username = ?").run(username);
  const blockConnection = (owner: string, peer: string) => sql.prepare("INSERT INTO connection_blocks (owner, peer) VALUES (?, ?)").run(owner, peer);
  const unblockConnection = (owner: string, peer: string) => sql.prepare("DELETE FROM connection_blocks WHERE owner = ? AND peer = ?").run(owner, peer);
  const blockNote = (owner: string, peer: string) => sql.prepare("INSERT INTO note_blocks (owner, peer) VALUES (?, ?)").run(owner, peer);
  const unblockNote = (owner: string, peer: string) => sql.prepare("DELETE FROM note_blocks WHERE owner = ? AND peer = ?").run(owner, peer);
  const decline = (requester: string, recipient: string, until = Date.now() + 30 * 86_400_000) =>
    sql.prepare(`INSERT INTO connection_cooldowns (requester, recipient, until) VALUES (?, ?, ?)
      ON CONFLICT(requester, recipient) DO UPDATE SET until = excluded.until`).run(requester, recipient, until);
  const clearCooldown = (requester: string, recipient: string) =>
    sql.prepare("DELETE FROM connection_cooldowns WHERE requester = ? AND recipient = ?").run(requester, recipient);
  const ageCooldown = (requester: string, recipient: string, ms: number) =>
    sql.prepare("UPDATE connection_cooldowns SET until = until - ? WHERE requester = ? AND recipient = ?").run(ms, requester, recipient);
  const ageEvents = (owner: string, ms: number) => sql.prepare("UPDATE find_interest_events SET created = created - ? WHERE owner = ?").run(ms, owner);
  const count = (table: string) => Number((sql.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n);
  return {
    sql, db, optIn, removeListing,
    blockConnection, unblockConnection, blockNote, unblockNote,
    decline, clearCooldown, ageCooldown, ageEvents, count,
  };
}

const isErr = (status: number, message?: string) => (e: unknown) =>
  e instanceof MutualInterestError && e.status === status && (message === undefined || e.message === message);

test("double opt-in never reveals unilateral interest or creates DMs", async () => {
  const { db, optIn, count } = setup();
  optIn("alice");
  optIn("bob");

  assert.deepEqual(await expressInterest(db, "alice", "bob"), { peer: "bob", interested: true, mutual: false });
  assert.deepEqual(await getInterest(db, "bob", "alice"), { peer: "alice", interested: false, mutual: false });
  assert.deepEqual(await listInterests(db, "bob"), []);

  const aliceList = await listInterests(db, "alice");
  assert.equal(aliceList.length, 1);
  assert.equal(aliceList[0].peer, "bob");
  assert.equal(aliceList[0].mutual, false);
  assert.deepEqual(Object.keys(aliceList[0]).sort(), ["created", "mutual", "peer"]);

  // Repeat express is idempotent and does not consume extra quota events.
  assert.deepEqual(await expressInterest(db, "alice", "bob"), { peer: "bob", interested: true, mutual: false });
  assert.equal(count("find_interest_events"), 1);

  // Editing an existing listing preserves active interest.
  optIn("alice");
  optIn("bob");
  assert.equal((await getInterest(db, "alice", "bob")).interested, true);

  // Reciprocation reveals mutual match for both sides without creating connections or messages.
  assert.deepEqual(await expressInterest(db, "bob", "alice"), { peer: "alice", interested: true, mutual: true });
  assert.deepEqual(await getInterest(db, "alice", "bob"), { peer: "bob", interested: true, mutual: true });
  assert.equal((await listInterests(db, "alice"))[0].mutual, true);
  assert.equal((await listInterests(db, "bob"))[0].mutual, true);
  assert.equal(count("connections"), 0);
  assert.equal(count("connection_messages"), 0);
});

test("prevents old interests reappearing after profile removal, block, or decline", async () => {
  const {
    db, optIn, removeListing,
    blockConnection, unblockConnection, blockNote, unblockNote,
    decline, clearCooldown, ageCooldown, count,
  } = setup();
  optIn("alice");
  optIn("bob");
  optIn("carol");
  optIn("dave");
  optIn("eve");

  // Profile removal revokes both directions so re-publishing never restores old interest or match.
  await expressInterest(db, "alice", "bob");
  await expressInterest(db, "bob", "alice");
  assert.equal((await getInterest(db, "alice", "bob")).mutual, true);
  removeListing("bob");
  assert.deepEqual(await getInterest(db, "alice", "bob"), { peer: "bob", interested: false, mutual: false });
  assert.deepEqual(await listInterests(db, "alice"), []);
  assert.deepEqual(await listInterests(db, "bob"), []);
  assert.equal(count("find_interests"), 0);
  await assert.rejects(expressInterest(db, "alice", "bob"), isErr(409, "Unable to save interest."));
  optIn("bob");
  assert.deepEqual(await listInterests(db, "alice"), []);
  assert.deepEqual(await listInterests(db, "bob"), []);
  assert.deepEqual(await getInterest(db, "alice", "bob"), { peer: "bob", interested: false, mutual: false });

  // Connection block drops both rows so unblocking never restores old interest.
  await expressInterest(db, "alice", "carol");
  await expressInterest(db, "carol", "alice");
  blockConnection("carol", "alice");
  assert.deepEqual(await getInterest(db, "alice", "carol"), { peer: "carol", interested: false, mutual: false });
  assert.deepEqual(await getInterest(db, "carol", "alice"), { peer: "alice", interested: false, mutual: false });
  await assert.rejects(expressInterest(db, "alice", "carol"), isErr(409, "Unable to save interest."));
  await assert.rejects(expressInterest(db, "carol", "alice"), isErr(409, "Unable to save interest."));
  unblockConnection("carol", "alice");
  assert.deepEqual(await listInterests(db, "alice"), []);
  assert.deepEqual(await listInterests(db, "carol"), []);

  // Note block drops both rows so unblocking never restores old interest.
  await expressInterest(db, "alice", "dave");
  await expressInterest(db, "dave", "alice");
  blockNote("dave", "alice");
  assert.deepEqual(await getInterest(db, "alice", "dave"), { peer: "dave", interested: false, mutual: false });
  assert.deepEqual(await getInterest(db, "dave", "alice"), { peer: "alice", interested: false, mutual: false });
  unblockNote("dave", "alice");
  assert.deepEqual(await listInterests(db, "alice"), []);
  assert.deepEqual(await listInterests(db, "dave"), []);

  // Decline cooldown drops both rows on INSERT and UPDATE and blocks re-express until expiry.
  await expressInterest(db, "alice", "eve");
  await expressInterest(db, "eve", "alice");
  decline("alice", "eve");
  assert.deepEqual(await getInterest(db, "alice", "eve"), { peer: "eve", interested: false, mutual: false });
  assert.deepEqual(await getInterest(db, "eve", "alice"), { peer: "alice", interested: false, mutual: false });
  await assert.rejects(expressInterest(db, "alice", "eve"), isErr(409, "Unable to save interest."));
  clearCooldown("alice", "eve");
  assert.deepEqual(await listInterests(db, "alice"), []);
  assert.deepEqual(await listInterests(db, "eve"), []);

  // Repeat decline (ON CONFLICT DO UPDATE) also clears renewed interests.
  decline("alice", "eve", Date.now() - 1000);
  await expressInterest(db, "alice", "eve");
  await expressInterest(db, "eve", "alice");
  assert.equal((await getInterest(db, "alice", "eve")).mutual, true);
  decline("alice", "eve", Date.now() + 30 * 86_400_000);
  assert.deepEqual(await getInterest(db, "alice", "eve"), { peer: "eve", interested: false, mutual: false });
  assert.deepEqual(await getInterest(db, "eve", "alice"), { peer: "alice", interested: false, mutual: false });
  ageCooldown("alice", "eve", 31 * 86_400_000);
  assert.deepEqual(await listInterests(db, "alice"), []);
  assert.equal((await expressInterest(db, "alice", "eve")).interested, true);
});

test("enforces case-sensitive usernames and unilateral privacy", async () => {
  const { db, optIn, removeListing, blockConnection } = setup();
  optIn("alice");
  optIn("Alice");
  optIn("bob");
  optIn("Bob");

  await expressInterest(db, "alice", "bob");
  await expressInterest(db, "Bob", "alice");
  await expressInterest(db, "bob", "Alice");

  assert.deepEqual(await getInterest(db, "alice", "bob"), { peer: "bob", interested: true, mutual: false });
  assert.deepEqual(await getInterest(db, "Alice", "bob"), { peer: "bob", interested: false, mutual: false });
  assert.deepEqual(await getInterest(db, "alice", "Bob"), { peer: "Bob", interested: false, mutual: false });
  assert.deepEqual(await listInterests(db, "Alice"), []);

  // Actions targeting a different case variant do not leak or mutate the original pair.
  blockConnection("Alice", "bob");
  removeListing("Bob");
  assert.deepEqual(await getInterest(db, "alice", "bob"), { peer: "bob", interested: true, mutual: false });
  await revokeInterest(db, "Alice", "bob");
  assert.deepEqual(await getInterest(db, "alice", "bob"), { peer: "bob", interested: true, mutual: false });

  // Matching exact case reveals mutual status for that pair only.
  assert.deepEqual(await expressInterest(db, "bob", "alice"), { peer: "alice", interested: true, mutual: true });
  assert.deepEqual(await getInterest(db, "Alice", "bob"), { peer: "bob", interested: false, mutual: false });
});

test("guards invalid inputs, delisted revocation, legacy rows, and requestId replay", async () => {
  const { sql, db, optIn, removeListing, blockConnection } = setup();
  await assert.rejects(expressInterest(db, "alice", "bob"), isErr(409, "Publish a Find listing to express interest."));
  optIn("alice");
  optIn("bob");
  optIn("carol");

  await assert.rejects(expressInterest(db, "alice", "alice"), isErr(400));
  await assert.rejects(expressInterest(db, "alice", "bad!name"), isErr(400));
  await assert.rejects(expressInterest(db, "alice", "a".repeat(33)), isErr(400));
  await assert.rejects(expressInterest(db, "alice", "unlisted"), isErr(409, "Unable to save interest."));
  await assert.rejects(expressInterest(db, "alice", "bob", "not-a-uuid"), isErr(400, "Invalid request."));
  await assert.rejects(revokeInterest(db, "alice", "alice"), isErr(400));

  // Replay of a consumed requestId never resurrects revoked or blocked interest.
  const reqId = crypto.randomUUID();
  assert.deepEqual(await expressInterest(db, "alice", "bob", reqId), { peer: "bob", interested: true, mutual: false });
  assert.deepEqual(await expressInterest(db, "alice", "bob", reqId), { peer: "bob", interested: true, mutual: false });
  assert.deepEqual(await revokeInterest(db, "alice", "bob"), { peer: "bob", interested: false, mutual: false });
  assert.deepEqual(await revokeInterest(db, "alice", "bob"), { peer: "bob", interested: false, mutual: false });
  assert.deepEqual(await expressInterest(db, "alice", "bob", reqId), { peer: "bob", interested: false, mutual: false });
  assert.deepEqual(await getInterest(db, "alice", "bob"), { peer: "bob", interested: false, mutual: false });
  await assert.rejects(expressInterest(db, "alice", "carol", reqId), isErr(409, "Unable to save interest."));

  // Block after express causes replayed requestId to fail closed without resurrection.
  const blockedReq = crypto.randomUUID();
  assert.equal((await expressInterest(db, "alice", "carol", blockedReq)).interested, true);
  blockConnection("carol", "alice");
  assert.deepEqual(await expressInterest(db, "alice", "carol", blockedReq), { peer: "carol", interested: false, mutual: false });

  // Even a legacy row that bypassed triggers stays hidden when peer is delisted.
  sql.exec("DROP TRIGGER find_interests_drop_on_profile_delete");
  optIn("legacy");
  await expressInterest(db, "alice", "legacy");
  await expressInterest(db, "legacy", "alice");
  removeListing("legacy");
  assert.deepEqual(await getInterest(db, "alice", "legacy"), { peer: "legacy", interested: false, mutual: false });
  assert.deepEqual(await listInterests(db, "alice"), []);
  await assert.rejects(expressInterest(db, "alice", "legacy"), isErr(409, "Unable to save interest."));
  assert.deepEqual(await revokeInterest(db, "alice", "legacy"), { peer: "legacy", interested: false, mutual: false });
});

test("enforces rolling daily cap and active cap across revokes and profile removal", async () => {
  const { db, optIn, removeListing, ageEvents } = setup();
  optIn("alice");
  optIn("bob");
  for (let i = 0; i < ACTIVE_INTEREST_LIMIT + 1; i++) optIn(`p${i}`);

  // Revoking cannot bypass the rolling 24h limit.
  for (let i = 0; i < DAILY_INTEREST_LIMIT; i++) {
    await expressInterest(db, "alice", "bob");
    await revokeInterest(db, "alice", "bob");
  }
  await assert.rejects(expressInterest(db, "alice", "bob"), isErr(429));

  // Deleting and re-publishing profile cannot bypass the rolling 24h limit.
  removeListing("alice");
  optIn("alice");
  await assert.rejects(expressInterest(db, "alice", "bob"), isErr(429));

  // Fill to the active cap across multiple days, then verify 51st is rejected until one is revoked.
  for (let i = 0; i < ACTIVE_INTEREST_LIMIT; i++) {
    if (i % DAILY_INTEREST_LIMIT === 0) ageEvents("alice", 86_400_001);
    await expressInterest(db, "alice", `p${i}`);
  }
  await assert.rejects(expressInterest(db, "alice", `p${ACTIVE_INTEREST_LIMIT}`), isErr(429));
  assert.equal((await expressInterest(db, "alice", "p0")).interested, true);
  await revokeInterest(db, "alice", "p0");
  assert.equal((await expressInterest(db, "alice", `p${ACTIVE_INTEREST_LIMIT}`)).interested, true);
});

test("race guards prevent duplicate events and enforce final daily slot", async () => {
  const { db, optIn, ageEvents, count } = setup();
  optIn("alice");
  optIn("bob");
  optIn("carol");
  for (let i = 0; i < DAILY_INTEREST_LIMIT; i++) optIn(`p${i}`);

  // Concurrent duplicate expresses record a single row and quota event.
  const dup = await Promise.all([
    expressInterest(db, "alice", "carol"),
    expressInterest(db, "alice", "carol"),
  ]);
  assert.deepEqual(dup, [
    { peer: "carol", interested: true, mutual: false },
    { peer: "carol", interested: true, mutual: false },
  ]);
  assert.equal(count("find_interest_events"), 1);

  // Concurrent expresses at the final daily slot allow only one write.
  ageEvents("alice", 86_400_001);
  for (let i = 0; i < DAILY_INTEREST_LIMIT - 1; i++) await expressInterest(db, "alice", `p${i}`);
  const race = await Promise.allSettled([
    expressInterest(db, "alice", `p${DAILY_INTEREST_LIMIT - 1}`),
    expressInterest(db, "alice", "bob"),
  ]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(race.filter((r) => r.status === "rejected" && isErr(429)(r.reason)).length, 1);
  assert.equal(count("find_interest_events"), DAILY_INTEREST_LIMIT + 1);
});

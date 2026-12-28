import assert from "node:assert/strict";
import test from "node:test";
import {
  ACTIVE_INTEREST_LIMIT, DAILY_INTEREST_LIMIT, expressInterest,
  getInterest, listInterests, MutualInterestError, revokeInterest,
} from "../lib/mutual-interest.ts";
import { sqliteD1 } from "./sqlite-d1.ts";

function setup() {
  const { sql, db } = sqliteD1();
  const optIn = (username: string) =>
    sql.prepare(`INSERT OR REPLACE INTO find_profiles
      (username, updated, role, company, headline, looking_for, topics, stages, location, url)
      VALUES (?, ?, 'Builder', 'Acme', 'Building systems', 'Founders', '["AI"]', '["Seed"]', 'SF', '')`)
      .run(username, Date.now());
  const removeListing = (username: string) => sql.prepare("DELETE FROM find_profiles WHERE username = ?").run(username);
  const blockConnection = (owner: string, peer: string) => sql.prepare("INSERT INTO connection_blocks (owner, peer) VALUES (?, ?)").run(owner, peer);
  const blockNote = (owner: string, peer: string) => sql.prepare("INSERT INTO note_blocks (owner, peer) VALUES (?, ?)").run(owner, peer);
  const ageEvents = (owner: string, ms: number) => sql.prepare("UPDATE find_interest_events SET created = created - ? WHERE owner = ?").run(ms, owner);
  const count = (table: string) => Number((sql.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n);
  return { db, optIn, removeListing, blockConnection, blockNote, ageEvents, count };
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

  // Reciprocation reveals mutual match for both sides without creating connections or messages.
  assert.deepEqual(await expressInterest(db, "bob", "alice"), { peer: "alice", interested: true, mutual: true });
  assert.deepEqual(await getInterest(db, "alice", "bob"), { peer: "bob", interested: true, mutual: true });
  assert.equal((await listInterests(db, "alice"))[0].mutual, true);
  assert.equal((await listInterests(db, "bob"))[0].mutual, true);
  assert.equal(count("connections"), 0);
  assert.equal(count("connection_messages"), 0);
});

test("validates usernames, listing consent, blocks, and revoke", async () => {
  const { db, optIn, removeListing, blockConnection, blockNote } = setup();
  await assert.rejects(expressInterest(db, "alice", "bob"), isErr(409, "Publish a Find listing to express interest."));
  optIn("alice");
  optIn("bob");
  optIn("carol");

  await assert.rejects(expressInterest(db, "alice", "alice"), isErr(400));
  await assert.rejects(expressInterest(db, "alice", "bad!name"), isErr(400));
  await assert.rejects(expressInterest(db, "alice", "a".repeat(33)), isErr(400));
  await assert.rejects(expressInterest(db, "alice", "unlisted"), isErr(409, "Unable to save interest."));
  await assert.rejects(revokeInterest(db, "alice", "alice"), isErr(400));

  // Blocks in either table and direction reject express with the same generic error and hide mutual.
  blockConnection("bob", "alice");
  await assert.rejects(expressInterest(db, "alice", "bob"), isErr(409, "Unable to save interest."));
  await assert.rejects(expressInterest(db, "bob", "alice"), isErr(409, "Unable to save interest."));

  await expressInterest(db, "alice", "carol");
  await expressInterest(db, "carol", "alice");
  assert.equal((await getInterest(db, "alice", "carol")).mutual, true);

  blockNote("carol", "alice");
  assert.equal((await getInterest(db, "alice", "carol")).mutual, false);
  assert.equal((await getInterest(db, "carol", "alice")).mutual, false);
  await assert.rejects(expressInterest(db, "alice", "carol"), isErr(409, "Unable to save interest."));

  // Removing a listing revokes mutual status without leaking unilateral peer interest.
  optIn("dave");
  await expressInterest(db, "alice", "dave");
  await expressInterest(db, "dave", "alice");
  assert.equal((await getInterest(db, "alice", "dave")).mutual, true);
  removeListing("dave");
  assert.equal((await getInterest(db, "alice", "dave")).mutual, false);
  await assert.rejects(expressInterest(db, "alice", "dave"), isErr(409, "Unable to save interest."));

  // Revoke clears own row and breaks match immediately; idempotent on repeat.
  optIn("eve");
  await expressInterest(db, "alice", "eve");
  await expressInterest(db, "eve", "alice");
  assert.deepEqual(await revokeInterest(db, "alice", "eve"), { peer: "eve", interested: false, mutual: false });
  assert.deepEqual(await revokeInterest(db, "alice", "eve"), { peer: "eve", interested: false, mutual: false });
  assert.deepEqual(await getInterest(db, "alice", "eve"), { peer: "eve", interested: false, mutual: false });
  assert.deepEqual(await getInterest(db, "eve", "alice"), { peer: "alice", interested: true, mutual: false });
});

test("enforces rolling daily cap and active cap even across revokes", async () => {
  const { db, optIn, ageEvents } = setup();
  optIn("alice");
  optIn("bob");
  for (let i = 0; i < ACTIVE_INTEREST_LIMIT + 1; i++) optIn(`p${i}`);

  // Revoking cannot bypass the rolling 24h limit.
  for (let i = 0; i < DAILY_INTEREST_LIMIT; i++) {
    await expressInterest(db, "alice", "bob");
    await revokeInterest(db, "alice", "bob");
  }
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

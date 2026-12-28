import assert from "node:assert/strict";
import test from "node:test";
import { acceptConnection, endConnection, requestConnection } from "../lib/connections.ts";
import {
  acceptWarmIntro,
  declineWarmIntro,
  dismissWarmIntro,
  listWarmIntros,
  proposeWarmIntro,
  WARM_INTRO_COOLDOWN_MS,
  WARM_INTRO_DAILY_LIMIT,
  WARM_INTRO_PENDING_LIMIT,
  WARM_INTRO_TTL_MS,
  warmIntroProfileLink,
  withdrawWarmIntro,
} from "../lib/warm-intros.ts";
import { sqliteD1 } from "./sqlite-d1.ts";

function setup() {
  const { sql, db } = sqliteD1();
  const optIn = (username: string) =>
    sql
      .prepare(
        `INSERT OR IGNORE INTO find_profiles
         (username, updated, role, company, headline, looking_for, topics, stages, location, url)
         VALUES (?, ?, 'Builder', 'Acme', 'Building systems', 'Founders', '["AI"]', '["Seed"]', 'SF', 'https://example.com')`,
      )
      .run(username, Date.now());
  const removeProfile = (username: string) =>
    sql.prepare("DELETE FROM find_profiles WHERE username = ?").run(username);
  const blockConnection = (owner: string, peer: string) =>
    sql.prepare("INSERT INTO connection_blocks (owner, peer) VALUES (?, ?)").run(owner, peer);
  const blockNote = (owner: string, peer: string) =>
    sql.prepare("INSERT INTO note_blocks (owner, peer) VALUES (?, ?)").run(owner, peer);
  const connect = async (a: string, b: string) => {
    optIn(b);
    const req = await requestConnection(db, a, b, "connect");
    return acceptConnection(db, b, req.id);
  };
  return { sql, db, optIn, removeProfile, blockConnection, blockNote, connect };
}

test("mutual opt-in flow keeps acceptance private and never creates a connection", async () => {
  const { db, optIn, connect } = setup();
  const now = Date.now();
  optIn("bob");
  optIn("carol");
  await connect("alice", "bob");
  await connect("alice", "carol");

  // Validation checks
  await assert.rejects(proposeWarmIntro(db, "alice", "alice", "bob", "self", now), /two different/);
  await assert.rejects(proposeWarmIntro(db, "alice", "bob", "bob", "same", now), /two different/);
  await assert.rejects(proposeWarmIntro(db, "alice", "bad!name", "carol", "bad", now), /two different/);
  for (const bad of [null, "", "   ", "x".repeat(281)])
    await assert.rejects(proposeWarmIntro(db, "alice", "bob", "carol", bad, now), /280/);

  const sent = await proposeWarmIntro(db, "alice", "bob", "carol", "  You should meet  ", now);
  assert.equal(sent.length, 1);
  const intro = sent[0];
  assert.deepEqual(Object.keys(intro).sort(), ["by", "expires", "first", "id", "second", "state", "text"]);
  assert.equal(intro.by, "alice");
  assert.equal(intro.first, "bob");
  assert.equal(intro.second, "carol");
  assert.equal(intro.text, "You should meet");
  assert.equal(intro.expires, now + WARM_INTRO_TTL_MS);
  assert.equal(intro.state, "sent");

  // Unrelated user sees nothing and cannot act
  assert.deepEqual(await listWarmIntros(db, "mallory", now), []);
  await assert.rejects(acceptWarmIntro(db, "mallory", intro.id, now), /changed/);
  await assert.rejects(declineWarmIntro(db, "mallory", intro.id, now), /changed/);
  await assert.rejects(withdrawWarmIntro(db, "mallory", intro.id, now), /changed/);
  await assert.rejects(dismissWarmIntro(db, "mallory", intro.id, now), /changed/);

  // Proposer cannot accept, decline, or dismiss an unready intro
  await assert.rejects(acceptWarmIntro(db, "alice", intro.id, now), /changed/);
  await assert.rejects(declineWarmIntro(db, "alice", intro.id, now), /changed/);
  await assert.rejects(dismissWarmIntro(db, "alice", intro.id, now), /changed/);

  // Duplicate proposal (either order, same or different proposer) rejected with same error
  await connect("dave", "bob");
  await connect("dave", "carol");
  await assert.rejects(proposeWarmIntro(db, "alice", "carol", "bob", "dup", now), /Unable/);
  await assert.rejects(proposeWarmIntro(db, "dave", "bob", "carol", "dup", now), /Unable/);

  // First recipient accepts privately
  const bobAfter = await acceptWarmIntro(db, "bob", intro.id, now);
  assert.equal(bobAfter[0].state, "waiting");
  // Idempotent repeat accept
  assert.equal((await acceptWarmIntro(db, "bob", intro.id, now))[0].state, "waiting");
  // Carol MUST still see 'received' (no private acceptance leak)
  assert.equal((await listWarmIntros(db, "carol", now))[0].state, "received");
  // Proposer MUST still see 'sent' (no private acceptance leak)
  assert.equal((await listWarmIntros(db, "alice", now))[0].state, "sent");

  // Second recipient accepts: all three become 'ready'
  const carolAfter = await acceptWarmIntro(db, "carol", intro.id, now);
  assert.equal(carolAfter[0].state, "ready");
  assert.equal((await listWarmIntros(db, "bob", now))[0].state, "ready");
  assert.equal((await listWarmIntros(db, "alice", now))[0].state, "ready");
  assert.equal(warmIntroProfileLink("bob"), "/feed?view=find&q=%40bob");
  assert.equal(warmIntroProfileLink("carol"), "/feed?view=find&q=%40carol");

  // Ready intro cannot be declined or withdrawn, only dismissed per participant
  await assert.rejects(declineWarmIntro(db, "bob", intro.id, now), /changed/);
  await assert.rejects(withdrawWarmIntro(db, "alice", intro.id, now), /changed/);

  assert.deepEqual(await dismissWarmIntro(db, "alice", intro.id, now), []);
  assert.equal((await listWarmIntros(db, "bob", now)).length, 1);
  assert.equal((await listWarmIntros(db, "carol", now)).length, 1);
  assert.deepEqual(await dismissWarmIntro(db, "bob", intro.id, now), []);
  assert.equal((await listWarmIntros(db, "carol", now)).length, 1);
  assert.deepEqual(await dismissWarmIntro(db, "carol", intro.id, now), []);
  // Double dismiss fails cleanly
  await assert.rejects(dismissWarmIntro(db, "carol", intro.id, now), /changed/);
});

test("warm intro never creates a connections row between recipients", async () => {
  const { sql, db, optIn, connect } = setup();
  const now = Date.now();
  optIn("bob");
  optIn("carol");
  await connect("alice", "bob");
  await connect("alice", "carol");

  const [intro] = await proposeWarmIntro(db, "alice", "bob", "carol", "meet", now);
  await acceptWarmIntro(db, "bob", intro.id, now);
  await acceptWarmIntro(db, "carol", intro.id, now);
  const direct = sql
    .prepare("SELECT * FROM connections WHERE pair_low = ? AND pair_high = ?")
    .get("bob", "carol");
  assert.equal(direct, undefined);
});

test("eligibility enforces accepted connections, public Find listings, no existing pair, and all pairwise blocks", async () => {
  const { db, optIn, connect } = setup();
  const now = Date.now();

  // Pending (unaccepted) or missing connection with proposer does not qualify
  optIn("bob");
  optIn("carol");
  optIn("stranger");
  await requestConnection(db, "alice", "bob", "pending");
  await connect("alice", "carol");
  await assert.rejects(proposeWarmIntro(db, "alice", "bob", "carol", "hi", now), /Unable/);
  await assert.rejects(proposeWarmIntro(db, "alice", "stranger", "carol", "hi", now), /Unable/);

  // Missing Find listing rejects with same generic error
  const { db: db2, optIn: optIn2, removeProfile: remove2, blockConnection: bc2, blockNote: bn2, connect: connect2 } = setup();
  await connect2("alice", "bob");
  await connect2("alice", "carol");
  remove2("carol");
  await assert.rejects(proposeWarmIntro(db2, "alice", "bob", "carol", "hi", now), /Unable/);
  optIn2("carol");

  // Existing pending OR connected pair between recipients rejects
  const pairPending = await requestConnection(db2, "bob", "carol", "already pending");
  await assert.rejects(proposeWarmIntro(db2, "alice", "bob", "carol", "hi", now), /Unable/);
  await acceptConnection(db2, "carol", pairPending.id);
  await assert.rejects(proposeWarmIntro(db2, "alice", "bob", "carol", "hi", now), /Unable/);
  await endConnection(db2, "bob", pairPending.id, "disconnect");

  // Pairwise block between recipients (connection_blocks)
  bc2("carol", "bob");
  await assert.rejects(proposeWarmIntro(db2, "alice", "bob", "carol", "hi", now), /Unable/);

  // Pairwise note_blocks between proposer and recipient, or between recipients
  await connect2("alice", "dave");
  await connect2("alice", "eve");
  bn2("eve", "alice");
  await assert.rejects(proposeWarmIntro(db2, "alice", "dave", "eve", "hi", now), /Unable/);

  await connect2("alice", "frank");
  bn2("frank", "dave");
  await assert.rejects(proposeWarmIntro(db2, "alice", "dave", "frank", "hi", now), /Unable/);
});

test("decline cooldown, expiry, withdrawal, and proposer limits", async () => {
  const { db, optIn, connect } = setup();
  const base = Date.now();
  optIn("bob");
  optIn("carol");
  await connect("alice", "bob");
  await connect("alice", "carol");
  await connect("dave", "bob");
  await connect("dave", "carol");

  // Recipient can decline even after the other has accepted, setting 30-day pair cooldown
  const [dIntro] = await proposeWarmIntro(db, "alice", "bob", "carol", "intro 1", base);
  await acceptWarmIntro(db, "bob", dIntro.id, base);
  assert.deepEqual(await declineWarmIntro(db, "carol", dIntro.id, base), []);
  assert.deepEqual(await listWarmIntros(db, "bob", base), []);
  assert.deepEqual(await listWarmIntros(db, "alice", base), []);
  // Blocked for same proposer and another proposer until cooldown expires
  await assert.rejects(proposeWarmIntro(db, "alice", "bob", "carol", "too soon", base + 1000), /Unable/);
  await assert.rejects(proposeWarmIntro(db, "dave", "bob", "carol", "too soon", base + 1000), /Unable/);
  // Allowed after cooldown expires
  const [afterCooldown] = await proposeWarmIntro(db, "alice", "bob", "carol", "later", base + WARM_INTRO_COOLDOWN_MS + 1);
  assert.equal(afterCooldown.state, "sent");

  // Expiry hides intro, blocks actions, and permits re-proposal
  const expiredAt = afterCooldown.expires;
  assert.deepEqual(await listWarmIntros(db, "alice", expiredAt), []);
  await assert.rejects(acceptWarmIntro(db, "bob", afterCooldown.id, expiredAt), /changed/);
  await assert.rejects(declineWarmIntro(db, "bob", afterCooldown.id, expiredAt), /changed/);
  await assert.rejects(withdrawWarmIntro(db, "alice", afterCooldown.id, expiredAt), /changed/);
  const [reproposed] = await proposeWarmIntro(db, "alice", "bob", "carol", "fresh", expiredAt + 1);
  assert.equal(reproposed.text, "fresh");
  await withdrawWarmIntro(db, "alice", reproposed.id, expiredAt + 1);

  // Rolling 24h limit cannot be bypassed by withdrawals
  const { db: dbLimit, optIn: optInLimit, connect: connectLimit } = setup();
  optInLimit("p1");
  optInLimit("p2");
  await connectLimit("alice", "p1");
  await connectLimit("alice", "p2");
  for (let i = 0; i < WARM_INTRO_DAILY_LIMIT; i++) {
    const [item] = await proposeWarmIntro(dbLimit, "alice", "p1", "p2", `try ${i}`, base + i);
    await withdrawWarmIntro(dbLimit, "alice", item.id, base + i);
  }
  await assert.rejects(proposeWarmIntro(dbLimit, "alice", "p1", "p2", "over daily", base + 1000), /limit/);
  // Next day succeeds
  const [nextDay] = await proposeWarmIntro(dbLimit, "alice", "p1", "p2", "next day", base + 86400000 + 100);
  assert.equal(nextDay.state, "sent");

  // Active pending limit of 10 per proposer
  const { db: dbPending, connect: connectPending } = setup();
  for (let i = 0; i < WARM_INTRO_PENDING_LIMIT + 2; i++) await connectPending("alice", `u${i}`);
  for (let i = 0; i < WARM_INTRO_PENDING_LIMIT; i++)
    await proposeWarmIntro(dbPending, "alice", `u${i}`, `u${i + 1}`, `pair ${i}`, base);
  await assert.rejects(
    proposeWarmIntro(dbPending, "alice", "u1", `u${WARM_INTRO_PENDING_LIMIT + 1}`, "over pending", base),
    /limit/,
  );
});

test("FK cascades and live note_blocks clean up warm intros", async () => {
  const { sql, db, optIn, removeProfile, blockNote, connect } = setup();
  const now = Date.now();
  optIn("bob");
  optIn("carol");
  const bobConn = await connect("alice", "bob");
  await connect("alice", "carol");

  // Removing a recipient's Find profile cascades warm_intros delete
  const [intro1] = await proposeWarmIntro(db, "alice", "bob", "carol", "cascade profile", now);
  removeProfile("carol");
  assert.equal(sql.prepare("SELECT id FROM warm_intros WHERE id = ?").get(intro1.id), undefined);
  assert.deepEqual(await listWarmIntros(db, "alice", now), []);

  // Disconnecting proposer from either recipient cascades warm_intros delete
  optIn("carol");
  const [intro2] = await proposeWarmIntro(db, "alice", "bob", "carol", "cascade conn", now);
  await endConnection(db, "alice", bobConn.id, "disconnect");
  assert.equal(sql.prepare("SELECT id FROM warm_intros WHERE id = ?").get(intro2.id), undefined);
  assert.deepEqual(await listWarmIntros(db, "carol", now), []);

  // Live note_blocks hides intro and blocks accept
  await connect("alice", "bob");
  const [intro3] = await proposeWarmIntro(db, "alice", "bob", "carol", "blocked later", now);
  blockNote("carol", "bob");
  assert.deepEqual(await listWarmIntros(db, "alice", now), []);
  assert.deepEqual(await listWarmIntros(db, "bob", now), []);
  assert.deepEqual(await listWarmIntros(db, "carol", now), []);
  await assert.rejects(acceptWarmIntro(db, "bob", intro3.id, now), /changed/);
});

test("a direct request replaces an unready introduction and a decline prevents revival", async () => {
  const { db, connect } = setup();
  await connect("alice", "bob");
  await connect("alice", "carol");
  const [intro] = await proposeWarmIntro(db, "alice", "bob", "carol", "Meet");
  await acceptWarmIntro(db, "bob", intro.id);
  const direct = await requestConnection(db, "bob", "carol", "Already met");
  await endConnection(db, "carol", direct.id, "decline");
  assert.deepEqual(await listWarmIntros(db, "carol"), []);
  await assert.rejects(acceptWarmIntro(db, "carol", intro.id), /changed/);
  await assert.rejects(proposeWarmIntro(db, "alice", "carol", "bob", "Meet again"), /Unable/);
});

test("blocking any participant removes consent and invalidates a cached introduction", async () => {
  for (const block of ["blockConnection", "blockNote"] as const) {
    const fx = setup();
    await fx.connect("alice", "bob");
    await fx.connect("alice", "carol");
    const [intro] = await proposeWarmIntro(fx.db, "alice", "bob", "carol", "Meet");
    fx[block]("carol", "alice");
    await assert.rejects(declineWarmIntro(fx.db, "bob", intro.id), /changed/);
    assert.equal(fx.sql.prepare("SELECT id FROM warm_intros").get(), undefined);
    assert.equal(fx.sql.prepare("SELECT until FROM warm_intro_cooldowns").get(), undefined);
  }
});

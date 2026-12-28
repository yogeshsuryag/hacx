import assert from "node:assert/strict";
import test from "node:test";
import { DAILY_MATCH_LIMIT, getDailyMatches, utcDayKey } from "../lib/daily-matches.ts";
import { DAILY_MATCH_CANDIDATE_LIMIT, readDailyMatches } from "../lib/daily-matches-store.ts";
import { validateFindProfile, type FindProfile } from "../lib/find.ts";
import { sqliteD1 } from "./sqlite-d1.ts";

function makeProfile(username: string, overrides: Partial<Omit<FindProfile, "username" | "updated">> = {}): FindProfile {
  return validateFindProfile({
    role: "Builder",
    headline: `Working on ${username}`,
    lookingFor: "Collaborators",
    topics: ["AI"],
    stages: ["Seed"],
    ...overrides,
  }, username, 1);
}

const names = (matches: ReturnType<typeof getDailyMatches>) => matches.map(m => m.profile.username);

test("returns empty when viewer listing is missing or pool has no eligible profiles", () => {
  const mine = makeProfile("alice", { role: "Founder" });
  assert.deepEqual(getDailyMatches(null, [mine], [], "2026-12-27"), []);
  assert.deepEqual(getDailyMatches(undefined, [mine], [], "2026-12-27"), []);
  assert.deepEqual(getDailyMatches(mine, [], [], "2026-12-27"), []);
  assert.deepEqual(getDailyMatches(mine, [mine], [], "2026-12-27"), []);
  assert.deepEqual(getDailyMatches(mine, [makeProfile("bob")], [], "2026-12-27", 0), []);
});

test("excludes self, connected, blocked, and duplicate profiles case-insensitively", () => {
  const mine = makeProfile("Alice", { role: "Founder" });
  const pool = [
    makeProfile("alice"),
    makeProfile("bob"),
    makeProfile("carol"),
    makeProfile("dave"),
    makeProfile("eve"),
    makeProfile("EVE"),
  ];
  const fromArray = getDailyMatches(mine, pool, ["Bob", "@CAROL"], "2026-12-27");
  assert.deepEqual(names(fromArray).sort(), ["dave", "eve"]);
  const fromSet = getDailyMatches(mine, pool, new Set(["bob", "carol"]), "2026-12-27");
  assert.deepEqual(names(fromSet), names(fromArray));
});

test("matches strictly on shared topics and compatible stages with truthful reasons and no scores", () => {
  const mine = makeProfile("alice", { role: "Founder", topics: ["AI", "SaaS"], stages: ["Seed"] });
  const pool = [
    makeProfile("no-topic", { topics: ["Climate"], stages: ["Seed"] }),
    makeProfile("bad-stage", { topics: ["AI"], stages: ["Growth"] }),
    makeProfile("open-stage", { role: "Investor", topics: ["SaaS"], stages: [] }),
    makeProfile("exact", { role: "Builder", topics: ["SaaS", "AI"], stages: ["Seed", "Pre-seed"] }),
  ];
  const matches = getDailyMatches(mine, pool, [], "2026-12-27");
  assert.deepEqual(names(matches).sort(), ["exact", "open-stage"]);

  const exact = matches.find(m => m.profile.username === "exact")!;
  assert.deepEqual(exact.topics, ["SaaS", "AI"]);
  assert.deepEqual(exact.stages, ["Seed"]);
  assert.equal(exact.complementary, true);
  assert.equal(exact.reason, "Shared SaaS, AI · Seed");
  assert.deepEqual(Object.keys(exact).sort(), ["complementary", "profile", "reason", "stages", "topics"]);

  const open = matches.find(m => m.profile.username === "open-stage")!;
  assert.deepEqual(open.topics, ["SaaS"]);
  assert.deepEqual(open.stages, []);
  assert.equal(open.reason, "Shared SaaS");

  const mineOpen = makeProfile("alice", { role: "Founder", topics: ["AI"], stages: [] });
  const fromOpen = getDailyMatches(mineOpen, [makeProfile("zoe", { stages: ["Growth"] })], [], "2026-12-27");
  assert.deepEqual(fromOpen[0].stages, []);
  assert.equal(fromOpen[0].reason, "Shared AI");
});

test("prioritizes complementary roles and fills remaining slots with peers marked non-complementary", () => {
  const mine = makeProfile("alice", { role: "Founder" });
  const mixed = [
    makeProfile("f1", { role: "Founder" }),
    makeProfile("f2", { role: "Founder" }),
    makeProfile("f3", { role: "Founder" }),
    makeProfile("b1", { role: "Builder" }),
    makeProfile("i1", { role: "Investor" }),
    makeProfile("b2", { role: "Builder" }),
  ];
  const full = getDailyMatches(mine, mixed, [], "2026-12-27");
  assert.equal(full.length, DAILY_MATCH_LIMIT);
  assert.ok(full.every(m => m.complementary));

  const partial = getDailyMatches(mine, [
    makeProfile("f1", { role: "Founder" }),
    makeProfile("f2", { role: "Founder" }),
    makeProfile("i1", { role: "Investor" }),
  ], [], "2026-12-27");
  assert.equal(partial[0].profile.username, "i1");
  assert.equal(partial[0].complementary, true);
  assert.equal(partial[1].complementary, false);
  assert.equal(partial[2].complementary, false);
});

test("rotates deterministically across consecutive UTC days and handles invalid dates", () => {
  const mine = makeProfile("alice", { role: "Founder" });
  const pool = ["u1", "u2", "u3", "u4", "u5", "u6"].map(u => makeProfile(u, { role: "Builder" }));
  const day1 = getDailyMatches(mine, pool, [], "2026-12-27");
  const day1Repeat = getDailyMatches(mine, pool, [], new Date("2026-12-27T18:30:00Z"));
  const day2 = getDailyMatches(mine, pool, [], "2026-12-28");
  assert.deepEqual(names(day1), names(day1Repeat));
  assert.equal(day1.length, 3);
  assert.equal(day2.length, 3);
  assert.equal(day1.some(m => names(day2).includes(m.profile.username)), false);
  assert.equal(utcDayKey(new Date("2026-12-27T23:59:59Z")), "2026-12-27");
  assert.equal(utcDayKey("invalid"), "1970-01-01");
  assert.equal(getDailyMatches(mine, pool, [], "invalid").length, 3);
  assert.equal(getDailyMatches(mine, pool, [], Date.UTC(1969, 11, 31)).length, 3);
});

function setupStore() {
  const { sql, db } = sqliteD1();
  const putListing = (
    username: string,
    overrides: Partial<Omit<FindProfile, "username" | "updated">> = {},
    updated = 1000,
  ) => {
    const profile = makeProfile(username, overrides);
    sql.prepare(
      `INSERT OR REPLACE INTO find_profiles
      (username, role, company, headline, looking_for, topics, stages, location, url, updated)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      profile.username,
      profile.role,
      profile.company,
      profile.headline,
      profile.lookingFor,
      JSON.stringify(profile.topics),
      JSON.stringify(profile.stages),
      profile.location,
      profile.url,
      updated,
    );
    return profile;
  };
  const connect = (requester: string, recipient: string, state: "pending" | "connected") => {
    const [pairLow, pairHigh] = [requester, recipient].sort();
    sql.prepare(
      `INSERT INTO connections (id, requester, recipient, pair_low, pair_high, intro, state, updated)
      VALUES (?, ?, ?, ?, ?, 'Hi', ?, ?)`,
    ).run(crypto.randomUUID(), requester, recipient, pairLow, pairHigh, state, Date.now());
  };
  return { sql, db, putListing, connect };
}

test("readDailyMatches requires an opt-in listing and valid inputs", async () => {
  const { sql, db, putListing } = setupStore();
  putListing("bob", { role: "Builder", topics: ["AI"], stages: ["Seed"] });
  sql.prepare("INSERT INTO profiles (username, preferences, updated) VALUES (?, '{}', 1)").run("unlisted");
  const day = Date.parse("2026-12-27T12:00:00Z");

  assert.deepEqual(await readDailyMatches(db, "unlisted", day), []);
  assert.deepEqual(await readDailyMatches(db, "bad!name", day), []);
  assert.deepEqual(await readDailyMatches(db, "bob", day, 0), []);
});

test("readDailyMatches enforces topic/stage overlap, listings only, and excludes relations, blocks, cooldowns, and self", async () => {
  const { sql, db, putListing, connect } = setupStore();
  const now = Date.parse("2026-12-27T12:00:00Z");
  putListing("alice", { role: "Founder", topics: ["AI", "SaaS"], stages: ["Seed"] });
  putListing("Alice", { role: "Builder", topics: ["AI"], stages: ["Seed"] }); // case-variant self
  sql.prepare("INSERT INTO profiles (username, preferences, updated) VALUES (?, '{}', 1)").run("no_listing");

  putListing("no_topic", { role: "Builder", topics: ["Climate"], stages: ["Seed"] });
  putListing("bad_stage", { role: "Builder", topics: ["AI"], stages: ["Growth"] });
  putListing("pending_out", { role: "Builder", topics: ["AI"], stages: ["Seed"] });
  putListing("pending_in", { role: "Builder", topics: ["AI"], stages: ["Seed"] });
  putListing("connected_out", { role: "Builder", topics: ["AI"], stages: ["Seed"] });
  putListing("connected_in", { role: "Builder", topics: ["AI"], stages: ["Seed"] });
  putListing("cblock_out", { role: "Builder", topics: ["AI"], stages: ["Seed"] });
  putListing("cblock_in", { role: "Builder", topics: ["AI"], stages: ["Seed"] });
  putListing("nblock_out", { role: "Builder", topics: ["AI"], stages: ["Seed"] });
  putListing("nblock_in", { role: "Builder", topics: ["AI"], stages: ["Seed"] });
  putListing("cool_out", { role: "Builder", topics: ["AI"], stages: ["Seed"] });
  putListing("cool_in", { role: "Builder", topics: ["AI"], stages: ["Seed"] });
  putListing("cool_expired", { role: "Investor", topics: ["SaaS"], stages: [] });
  putListing("eligible", { role: "Builder", topics: ["SaaS", "AI"], stages: ["Seed", "Pre-seed"] });

  connect("alice", "pending_out", "pending");
  connect("pending_in", "alice", "pending");
  connect("alice", "connected_out", "connected");
  connect("connected_in", "alice", "connected");
  sql.prepare("INSERT INTO connection_blocks (owner, peer) VALUES (?, ?)").run("alice", "cblock_out");
  sql.prepare("INSERT INTO connection_blocks (owner, peer) VALUES (?, ?)").run("cblock_in", "alice");
  sql.prepare("INSERT INTO note_blocks (owner, peer) VALUES (?, ?)").run("alice", "nblock_out");
  sql.prepare("INSERT INTO note_blocks (owner, peer) VALUES (?, ?)").run("nblock_in", "alice");
  sql.prepare("INSERT INTO connection_cooldowns (requester, recipient, until) VALUES (?, ?, ?)").run("alice", "cool_out", now + 60_000);
  sql.prepare("INSERT INTO connection_cooldowns (requester, recipient, until) VALUES (?, ?, ?)").run("cool_in", "alice", now + 60_000);
  sql.prepare("INSERT INTO connection_cooldowns (requester, recipient, until) VALUES (?, ?, ?)").run("alice", "cool_expired", now);

  const matches = await readDailyMatches(db, "alice", now);
  assert.deepEqual(names(matches).sort(), ["cool_expired", "eligible"]);
  const eligible = matches.find(m => m.profile.username === "eligible")!;
  assert.equal(eligible.complementary, true);
  assert.equal(eligible.reason, "Shared SaaS, AI · Seed");
  const expired = matches.find(m => m.profile.username === "cool_expired")!;
  assert.equal(expired.complementary, true);
  assert.equal(expired.reason, "Shared SaaS");
});

test("readDailyMatches bounds SQL reads, prefers complementary roles, and rotates by UTC day", async () => {
  const { db, putListing } = setupStore();
  putListing("alice", { role: "Founder", topics: ["AI"], stages: ["Seed"] }, 1);
  // Newer same-role peers must not crowd out older complementary candidates within the SQL bound.
  for (let i = 0; i < DAILY_MATCH_CANDIDATE_LIMIT + 10; i++) {
    putListing(`peer_${String(i).padStart(3, "0")}`, { role: "Founder", topics: ["AI"], stages: ["Seed"] }, 10_000 + i);
  }
  for (let i = 0; i < 6; i++) {
    putListing(`comp_${i}`, { role: i % 2 === 0 ? "Builder" : "Investor", topics: ["AI"], stages: ["Seed"] }, 100 + i);
  }

  const queries: string[] = [];
  const boundDb = {
    prepare(query: string) {
      queries.push(query);
      return db.prepare(query);
    },
    batch: db.batch.bind(db),
  } as unknown as D1Database;

  const day1 = await readDailyMatches(boundDb, "alice", Date.parse("2026-12-27T08:00:00Z"));
  const day1Later = await readDailyMatches(db, "alice", Date.parse("2026-12-27T23:59:59Z"));
  const day2 = await readDailyMatches(db, "alice", Date.parse("2026-12-28T00:00:00Z"));

  assert.ok(queries.some(q => /\bLIMIT\s+\?3\b/.test(q)));
  assert.equal(day1.length, DAILY_MATCH_LIMIT);
  assert.ok(day1.every(m => m.complementary));
  assert.deepEqual(names(day1), names(day1Later));
  assert.equal(day2.length, DAILY_MATCH_LIMIT);
  assert.ok(day2.every(m => m.complementary));
  assert.equal(day1.some(m => names(day2).includes(m.profile.username)), false);
});

import assert from "node:assert/strict";
import test from "node:test";
import { DAILY_MATCH_LIMIT, getDailyMatches, utcDayKey } from "../lib/daily-matches.ts";
import { validateFindProfile, type FindProfile } from "../lib/find.ts";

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

import assert from "node:assert/strict";
import test from "node:test";
import { putFind } from "../db/find.ts";
import {
  FIND_ROLES,
  FIND_STAGES,
  FIND_TOPICS,
  FindError,
  validateFindProfile,
} from "../lib/find.ts";
import { readFind, writeFind } from "../lib/find-store.ts";
import { sqliteD1 } from "./sqlite-d1.ts";

const PROFILE_KEYS = ["company", "headline", "location", "lookingFor", "role", "stages", "topics", "updated", "url", "username"];
const params = (query: string) => new URLSearchParams(query);
const listing = (overrides: Record<string, unknown> = {}) => ({
  role: "Founder",
  headline: "Building search for engineers",
  lookingFor: "Design partners",
  topics: ["AI"],
  stages: ["Seed"],
  company: "Acme Labs",
  location: "Berlin",
  url: "https://acme.example/find",
  ...overrides,
});

function rejects(run: () => unknown, pattern: RegExp, status = 400) {
  assert.throws(
    run,
    (error: unknown) => error instanceof FindError && error.status === status && pattern.test(error.message),
  );
}

async function rejectsAsync(run: () => Promise<unknown>, pattern: RegExp, status = 400) {
  await assert.rejects(
    run,
    (error: unknown) => error instanceof FindError && error.status === status && pattern.test(error.message),
  );
}

async function seed(db: D1Database, user: string, updated: number, overrides: Record<string, unknown> = {}) {
  await putFind(db, validateFindProfile(listing(overrides), user, updated));
}

async function profile(db: D1Database, username: string) {
  const result = await readFind(db, params(new URLSearchParams({ user: username }).toString()));
  if (!("profile" in result)) throw new Error("Expected a single-profile response.");
  return result.profile;
}

async function list(db: D1Database, values: Record<string, string> = {}) {
  const result = await readFind(db, new URLSearchParams(values));
  if (!("profiles" in result) || !result.profiles) throw new Error("Expected a list response.");
  return { profiles: result.profiles, more: result.more };
}

test("validation trims, bounds and whitelists only explicit public listing fields", () => {
  const failure = new FindError("Bad listing.", 409);
  assert.ok(failure instanceof Error);
  assert.equal(failure.status, 409);
  assert.equal(new FindError("Bad listing.").status, 400);
  const profile = validateFindProfile(
    {
      ...listing({ company: "  Acme  ", headline: "  Builds tools  ", location: " Berlin ", url: " https://acme.example/path?x=1 " }),
      username: "mallory",
      updated: 5,
      owner: "mallory",
      cookie: "session-secret",
    },
    "alice",
    42,
  );
  assert.deepEqual(profile, {
    username: "alice",
    role: "Founder",
    company: "Acme",
    headline: "Builds tools",
    lookingFor: "Design partners",
    topics: ["AI"],
    stages: ["Seed"],
    location: "Berlin",
    url: "https://acme.example/path?x=1",
    updated: 42,
  });
  assert.deepEqual(Object.keys(profile).sort(), PROFILE_KEYS);
  assert.ok(!JSON.stringify(profile).includes("secret"));

  const minimal = validateFindProfile({ role: "Builder", headline: "H", lookingFor: "L", topics: ["Other"] }, "bob", 7);
  assert.equal(minimal.company, "");
  assert.equal(minimal.location, "");
  assert.equal(minimal.url, "");
  assert.deepEqual(minimal.stages, []);
  assert.deepEqual(validateFindProfile(listing({ headline: "h".repeat(160), lookingFor: "l".repeat(120), company: "c".repeat(64), location: "x".repeat(64), url: "https://example.com/" + "a".repeat(280) }), "bob", 7).headline.length, 160);
  assert.equal(validateFindProfile(listing({ topics: FIND_TOPICS.slice(0, 4), stages: FIND_STAGES.slice(0, 4) }), "bob", 7).stages.length, 4);

  for (const input of [null, undefined, [], "listing", 5]) rejects(() => validateFindProfile(input, "alice", 1), /listing details/);
  for (const role of [undefined, "", "founder", "Recruiter", 3]) rejects(() => validateFindProfile({ ...listing(), role }, "alice", 1), /role/);
  for (const role of FIND_ROLES) assert.equal(validateFindProfile({ ...listing(), role }, "alice", 1).role, role);

  for (const headline of [undefined, null, "", "   ", "h".repeat(161), 7]) rejects(() => validateFindProfile({ ...listing(), headline }, "alice", 1), /headline/i);
  for (const lookingFor of [undefined, null, "", "   ", "l".repeat(121), ["x"]]) rejects(() => validateFindProfile({ ...listing(), lookingFor }, "alice", 1), /looking for/i);
  for (const company of ["c".repeat(65), 7, {}]) rejects(() => validateFindProfile({ ...listing(), company }, "alice", 1), /company/i);
  for (const location of ["x".repeat(65), 7]) rejects(() => validateFindProfile({ ...listing(), location }, "alice", 1), /location/i);

  for (const topics of [[], "AI", null, ["AI", "AI"], ["Crypto"], [...FIND_TOPICS.slice(0, 4), "Other"], [1]]) rejects(() => validateFindProfile({ ...listing(), topics }, "alice", 1), /topics/);
  for (const topics of FIND_TOPICS) assert.deepEqual(validateFindProfile({ ...listing(), topics: [topics] }, "alice", 1).topics, [topics]);
  for (const stages of [["Seed", "Seed"], ["Series B"], FIND_STAGES, "Seed", [null]]) rejects(() => validateFindProfile({ ...listing(), stages }, "alice", 1), /stages/);
  for (const stages of FIND_STAGES) assert.deepEqual(validateFindProfile({ ...listing(), stages: [stages] }, "alice", 1).stages, [stages]);
  assert.deepEqual(validateFindProfile(listing({ stages: undefined }), "alice", 1).stages, []);

  for (const url of ["https://example.com/" + "a".repeat(281)]) rejects(() => validateFindProfile({ ...listing(), url }, "alice", 1), /url/i);
  for (const url of ["ftp://example.com", "javascript:alert(1)", "mailto:alice@example.com", "example.com", "//example.com", "http://", "https://user:pass@example.com", "https://user@example.com", "https://exa mple.com"])
    rejects(() => validateFindProfile({ ...listing(), url }, "alice", 1), /http or https/);
  rejects(() => validateFindProfile({ ...listing(), url: 7 }, "alice", 1), /valid url/);
  for (const url of ["", "http://example.com", "https://example.com/path?x=1#top", "https://sub.example.co.uk:8443/a"])
    assert.equal(validateFindProfile({ ...listing(), url }, "alice", 1).url, url);
});

test("publish stores one listing under the session owner and remove deletes it", async () => {
  const { db, sql } = sqliteD1();
  try {
    assert.equal(await profile(db, "alice"), null);
    const published = await writeFind(db, "alice", {
      owner: "alice",
      action: "publish",
      profile: { ...listing({ headline: "  First headline  " }), username: "mallory", updated: 1 },
    });
    const first = published.profile;
    assert.ok(first);
    assert.equal(first.username, "alice");
    assert.equal(first.headline, "First headline");
    assert.ok(first.updated > 1);
    assert.deepEqual(Object.keys(first).sort(), PROFILE_KEYS);
    assert.deepEqual(await profile(db, "alice"), first);
    assert.equal(await profile(db, "mallory"), null);

    await new Promise((resolve) => setTimeout(resolve, 5));
    const updated = await writeFind(db, "alice", {
      owner: "alice",
      action: "publish",
      profile: { ...listing({ role: "Investor", topics: ["Fintech", "AI"], stages: [], url: "" }), updated: 99 },
    });
    const second = updated.profile;
    assert.ok(second);
    assert.equal(second.role, "Investor");
    assert.deepEqual(second.topics, ["Fintech", "AI"]);
    assert.deepEqual(second.stages, []);
    assert.equal(second.url, "");
    assert.ok(second.updated > first.updated);
    assert.deepEqual(await profile(db, "alice"), second);
    assert.equal(sql.prepare("SELECT count(*) AS n FROM find_profiles").get()!.n, 1);

    await writeFind(db, "bob", { owner: "bob", action: "publish", profile: listing({ role: "Builder" }) });
    assert.deepEqual((await profile(db, "alice"))?.role, "Investor");
    assert.deepEqual((await profile(db, "bob"))?.role, "Builder");

    assert.deepEqual(await writeFind(db, "alice", { owner: "alice", action: "remove" }), { profile: null });
    assert.equal(await profile(db, "alice"), null);
    assert.deepEqual((await profile(db, "bob"))?.role, "Builder");
    assert.deepEqual(await writeFind(db, "alice", { owner: "alice", action: "remove" }), { profile: null });
    assert.equal(sql.prepare("SELECT count(*) AS n FROM find_profiles").get()!.n, 1);
  } finally {
    sql.close();
  }
});

test("writes require the owner to match and failures leave the stored listing untouched", async () => {
  const { db, sql } = sqliteD1();
  try {
    await writeFind(db, "alice", { owner: "alice", action: "publish", profile: listing() });

    await rejectsAsync(() => writeFind(db, "alice", { owner: "bob", action: "publish", profile: listing({ headline: "Hijacked" }) }), /account changed/, 401);
    await rejectsAsync(() => writeFind(db, "bob", { owner: "alice", action: "publish", profile: listing({ headline: "Hijacked" }) }), /account changed/, 401);
    await rejectsAsync(() => writeFind(db, "bob", { owner: "alice", action: "remove" }), /account changed/, 401);
    await rejectsAsync(() => writeFind(db, "alice", { action: "publish", profile: listing() }), /account changed/, 401);
    await rejectsAsync(() => writeFind(db, "bad name", { owner: "bad name", action: "remove" }), /account changed/, 401);
    await rejectsAsync(() => writeFind(db, "alice", { owner: "alice", action: "delete" }), /Invalid action/, 400);
    await rejectsAsync(() => writeFind(db, "alice", { owner: "alice" }), /Invalid action/, 400);
    await rejectsAsync(() => writeFind(db, "alice", { owner: "alice", action: "publish", profile: listing({ headline: "" }) }), /headline/i, 400);
    await rejectsAsync(() => writeFind(db, "alice", { owner: "alice", action: "publish", profile: listing({ url: "javascript:alert(1)" }) }), /http or https/, 400);
    await rejectsAsync(() => writeFind(db, "alice", { owner: "alice", action: "publish", profile: null }), /listing details/, 400);

    assert.equal((await profile(db, "alice"))?.headline, "Building search for engineers");
    assert.equal(sql.prepare("SELECT count(*) AS n FROM find_profiles").get()!.n, 1);
  } finally {
    sql.close();
  }
});

test("the directory returns 24 newest profiles per page with deterministic ordering", async () => {
  const { db, sql } = sqliteD1();
  try {
    for (let i = 1; i <= 26; i++)
      await seed(db, `user${String(i).padStart(2, "0")}`, 5000 + i, { role: i % 3 === 0 ? "Investor" : "Builder" });

    const first = await list(db);
    assert.equal(first.more, true);
    assert.deepEqual(first.profiles.map((p) => p.username), Array.from({ length: 24 }, (_, i) => `user${String(26 - i).padStart(2, "0")}`));
    assert.equal(first.profiles[0].role, "Builder");
    assert.equal(first.profiles[23].role, "Investor");

    const second = await list(db, { page: "1" });
    assert.deepEqual(second, { profiles: [await profile(db, "user02"), await profile(db, "user01")], more: false });
    assert.deepEqual(await list(db, { page: "2" }), { profiles: [], more: false });
    assert.deepEqual(await list(db, { page: "0" }), first);
    assert.deepEqual(await list(db, { page: "" }), first);
    assert.deepEqual(await list(db, { page: "1000" }), { profiles: [], more: false });

    for (const page of ["-1", "1.5", "abc", "1001", " 1", "1e2", "9007199254740993"])
      await rejectsAsync(() => list(db, { page }), /valid page/, 400);

    const tied = sqliteD1();
    try {
      await seed(tied.db, "carol", 9000);
      await seed(tied.db, "alice", 9000);
      await seed(tied.db, "bob", 9000);
      assert.deepEqual((await list(tied.db)).profiles.map((p) => p.username), ["alice", "bob", "carol"]);
    } finally {
      tied.sql.close();
    }

    const full = sqliteD1();
    try {
      for (let i = 1; i <= 24; i++) await seed(full.db, `member${i}`, 100 + i);
      const exact = await list(full.db);
      assert.equal(exact.profiles.length, 24);
      assert.equal(exact.more, false);
      await seed(full.db, "member25", 50);
      assert.deepEqual((await list(full.db)).profiles.map((p) => p.username), ["member24", ...Array.from({ length: 23 }, (_, i) => `member${23 - i}`)]);
      assert.equal((await list(full.db)).more, true);
    } finally {
      full.sql.close();
    }
  } finally {
    sql.close();
  }
});

test("filters and substring search combine with safe parameterized SQL", async () => {
  const { db, sql } = sqliteD1();
  try {
    await seed(db, "alice", 7000, { role: "Founder", topics: ["AI", "Developer tools"], stages: ["Pre-seed"], company: "Acme Labs", headline: "Building search for engineers", lookingFor: "Design partners", location: "Berlin", url: "https://acme.example/find" });
    await seed(db, "bob", 8000, { role: "Investor", topics: ["Fintech", "AI"], stages: ["Seed", "Series A"], company: "North VC", headline: "Backing infrastructure founders", lookingFor: "Seed deals", location: "New York", url: "https://north.example" });
    await seed(db, "carol", 6000, { role: "Builder", topics: ["Design"], stages: [], company: "", headline: "Designer who codes", lookingFor: "A founding team", location: "Remote", url: "" });

    const names = async (values: Record<string, string>) => (await list(db, values)).profiles.map((p) => p.username);
    assert.deepEqual(await names({}), ["bob", "alice", "carol"]);
    assert.deepEqual(await names({ role: "" }), ["bob", "alice", "carol"]);
    assert.deepEqual(await names({ role: "Founder" }), ["alice"]);
    assert.deepEqual(await names({ role: " Investor " }), ["bob"]);
    assert.deepEqual(await names({ role: "Builder" }), ["carol"]);
    assert.deepEqual(await names({ topic: "AI" }), ["bob", "alice"]);
    assert.deepEqual(await names({ topic: "AI", role: "Founder" }), ["alice"]);
    assert.deepEqual(await names({ topic: "Fintech", role: "Founder" }), []);
    assert.deepEqual(await names({ stage: "Seed" }), ["bob"]);
    assert.deepEqual(await names({ stage: "Series A" }), ["bob"]);
    assert.deepEqual(await names({ topic: "AI", stage: "Pre-seed" }), ["alice"]);
    assert.deepEqual(await names({ topic: "AI", stage: "Seed", role: "Investor" }), ["bob"]);
    assert.deepEqual(await names({ q: "nonexistent" }), []);

    for (const q of ["alice", "@alice", "ALI", "ALICE"])
      assert.deepEqual(await names({ q }), ["alice"], q);
    assert.deepEqual(await names({ q: "@bob" }), ["bob"]);
    assert.deepEqual(await names({ q: "acme" }), ["alice"]);
    assert.deepEqual(await names({ q: "Berlin" }), ["alice"]);
    assert.deepEqual(await names({ q: "design partners" }), ["alice"]);
    assert.deepEqual(await names({ q: "https://north.example" }), ["bob"]);
    assert.deepEqual(await names({ q: "fintech" }), ["bob"]);
    assert.deepEqual(await names({ q: "series a" }), ["bob"]);
    assert.deepEqual(await names({ q: "who codes" }), ["carol"]);
    assert.deepEqual(await names({ q: "SEARCH" }), ["alice"]);
    assert.deepEqual(await names({ q: "acme", role: "Investor" }), []);
    assert.deepEqual(await names({ q: "acme", role: "Founder", topic: "AI", stage: "Pre-seed" }), ["alice"]);
    assert.deepEqual(await names({ q: "  acme  " }), ["alice"]);

    for (const q of ["@", "@ALI", "@@alice", "[", '"', "%", "_", "' OR 1=1 --", "AI\"] OR 1=1 --", "alice' --"])
      assert.deepEqual(await names({ q }), [], q);
    assert.equal(sql.prepare("SELECT count(*) AS n FROM find_profiles").get()!.n, 3);

    const invalid: Record<string, string>[] = [{ role: "Recruiter" }, { role: "founder" }, { topic: "Crypto" }, { topic: "ai" }, { stage: "Series B" }, { stage: "seed" }, { q: "x".repeat(101) }];
    for (const values of invalid)
      await rejectsAsync(() => list(db, values), /Select a valid|Search must be at most/, 400);
    assert.deepEqual(await names({ q: "x".repeat(100) }), []);
    assert.deepEqual(await names({ unknown: "ignored" }), ["bob", "alice", "carol"]);
  } finally {
    sql.close();
  }
});

test("single lookups and shortlists validate usernames and skip missing profiles", async () => {
  const { db, sql } = sqliteD1();
  try {
    await seed(db, "alice", 1000, { role: "Founder" });
    await seed(db, "a_b-c", 2000, { role: "Builder" });

    assert.equal((await profile(db, "alice"))?.role, "Founder");
    assert.equal(await profile(db, "nobody"), null);
    assert.equal((await profile(db, "a_b-c"))?.role, "Builder");

    for (const query of ["user=", "user=bad%20name", "user=" + "a".repeat(33), "user=%3Cscript%3E"])
      await rejectsAsync(() => readFind(db, params(query)), /valid username/, 400);
    assert.equal(await profile(db, "a".repeat(32)), null);

    assert.deepEqual(await list(db, { users: "missing,alice" }), { profiles: [await profile(db, "alice")], more: false });
    assert.deepEqual(await list(db, { users: " a_b-c , alice, a_b-c, missing " }), { profiles: [await profile(db, "a_b-c"), await profile(db, "alice")], more: false });
    assert.deepEqual(await list(db, { users: "missing" }), { profiles: [], more: false });

    for (const users of ["", ",", "alice,", "alice,bad name", "alice,<script>", "alice," + "a".repeat(33)])
      await rejectsAsync(() => list(db, { users }), /valid usernames/, 400);
    await rejectsAsync(() => list(db, { users: "x".repeat(3301) }), /up to 100 usernames/, 400);

    // A shortlist never pages or applies directory filters.
    const first = await list(db, { users: "alice", role: "Recruiter", page: "bad" });
    assert.deepEqual(first, { profiles: [await profile(db, "alice")], more: false });

    // Seeded 100 valid usernames succeed; 101 are refused.
    for (let i = 1; i <= 100; i++) await seed(db, `m${i}`, 3000 + i, { role: "Builder" });
    const hundred = Array.from({ length: 100 }, (_, i) => `m${i + 1}`).join(",");
    const satisfied = await list(db, { users: hundred });
    assert.equal(satisfied.more, false);
    assert.equal(satisfied.profiles.length, 100);
    assert.equal(satisfied.profiles[0].username, "m100");
    assert.equal(satisfied.profiles[99].username, "m1");
    await rejectsAsync(() => list(db, { users: hundred + ",m1" }), /up to 100 usernames/, 400);
  } finally {
    sql.close();
  }
});

test("single lookups take precedence over shortlists and directory filters", async () => {
  const { db, sql } = sqliteD1();
  try {
    await seed(db, "alice", 1000);
    await seed(db, "bob", 2000);
    assert.deepEqual(await readFind(db, params("user=alice&users=bob&role=Recruiter&page=bad")), { profile: await profile(db, "alice") });
    assert.deepEqual(await list(db, { users: "alice,bob", role: "Recruiter", page: "bad" }), { profiles: [await profile(db, "bob"), await profile(db, "alice")], more: false });
  } finally {
    sql.close();
  }
});

test("a shared handle cannot be redirected by mentions or similar names", async () => {
  const { db } = sqliteD1();
  await putFind(db, validateFindProfile(listing({ headline: "Meet @bob" }), "bobby"));
  const result = await readFind(db, params("q=%40bob"));
  assert.deepEqual(result, { profiles: [], more: false });
});

test("match requires an actual shared focus and compatible stage, excluding yourself", async () => {
  const { db } = sqliteD1();
  await seed(db, "founder", 8);
  await seed(db, "later", 7, { role: "Investor", stages: ["Growth"] });
  await seed(db, "right", 6, { role: "Investor", stages: ["Seed", "Series A"] });
  await seed(db, "any", 5, { role: "Builder", stages: [] });
  await seed(db, "other", 4, { role: "Builder", topics: ["Health"] });
  const names = async (match: string, role = "") =>
    (await list(db, {match, role})).profiles.map(p => p.username);
  assert.deepEqual(await names("founder"), ["right", "any"]);
  assert.deepEqual(await names("founder", "Investor"), ["right"]);
  assert.deepEqual(await names("missing"), []);
  await assert.rejects(names("bad!"));
});

import assert from "node:assert/strict";
import test from "node:test";
import { putFind, deleteFind } from "../db/find.ts";
import { FindError, validateFindProfile } from "../lib/find.ts";
import {
  SIGNAL_INTENTIONS, formatSignalExpiry, readActiveSignals, readFindSignals, validateFindSignal, writeFindSignal,
} from "../lib/find-signals.ts";
import { readFind } from "../lib/find-store.ts";
import { sqliteD1 } from "./sqlite-d1.ts";

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

async function seedProfile(db: D1Database, username: string, updated = NOW, overrides: Record<string, unknown> = {}) {
  await putFind(db, validateFindProfile({
    role: "Founder", headline: "Building tools", lookingFor: "Partners", topics: ["AI"], stages: ["Seed"], ...overrides,
  }, username, updated));
}

function rejects(run: () => unknown, status = 400) {
  assert.throws(run, (err: unknown) => err instanceof FindError && err.status === status);
}

test("validation enforces allowed intentions, clean open hours, and bounded expiry", () => {
  const signal = validateFindSignal(
    { intentions: ["raising", "hiring"], openHours: "  Tue–Thu   10–12 UTC  ", ttlDays: 14, username: "mallory", expiresAt: 1 },
    "alice", NOW,
  );
  assert.deepEqual(signal, {
    username: "alice", intentions: ["raising", "hiring"], openHours: "Tue–Thu 10–12 UTC", expiresAt: NOW + 14 * DAY, updated: NOW,
  });
  assert.equal(validateFindSignal({ openHours: "Fri 2pm PT" }, "alice", NOW).expiresAt, NOW + 7 * DAY);
  rejects(() => validateFindSignal(null, "alice", NOW));
  rejects(() => validateFindSignal({ intentions: [], openHours: "   " }, "alice", NOW));
  rejects(() => validateFindSignal({ intentions: ["unknown"] }, "alice", NOW));
  rejects(() => validateFindSignal({ intentions: ["raising", "raising"] }, "alice", NOW));
  rejects(() => validateFindSignal({ intentions: ["raising"], openHours: "line1\nline2" }, "alice", NOW));
  rejects(() => validateFindSignal({ intentions: ["raising"], openHours: "a".repeat(65) }, "alice", NOW));
  rejects(() => validateFindSignal({ intentions: ["raising"], ttlDays: 0 }, "alice", NOW));
  rejects(() => validateFindSignal({ intentions: ["raising"], ttlDays: 31 }, "alice", NOW));
  assert.deepEqual([...SIGNAL_INTENTIONS], ["raising", "hiring", "co-founder", "design partners"]);
  assert.equal(formatSignalExpiry(NOW - 1, NOW), "");
  assert.equal(formatSignalExpiry(NOW + 3 * 3_600_000, NOW), "3h left");
  assert.equal(formatSignalExpiry(NOW + 3 * DAY, NOW), "3d left");
});

async function readOne(db: D1Database, username: string, now: number) {
  const res = await readFindSignals(db, new URLSearchParams({ user: username }), now);
  if (!("signal" in res)) throw new Error("Expected single signal.");
  return res.signal;
}

async function readMany(db: D1Database, usernames: string[], now: number) {
  const res = await readFindSignals(db, new URLSearchParams({ users: usernames.join(",") }), now);
  if (!("signals" in res)) throw new Error("Expected signal list.");
  return res.signals;
}

test("owner auth, opt-in privacy, expiry pruning, and cascade delete", async () => {
  const { sql, db } = sqliteD1();
  await assert.rejects(() => writeFindSignal(db, "alice", { action: "set", owner: "bob", signal: { intentions: ["hiring"] } }, NOW),
    (err: unknown) => err instanceof FindError && err.status === 401);
  await assert.rejects(() => writeFindSignal(db, "alice", { action: "set", owner: "alice", signal: { intentions: ["hiring"] } }, NOW),
    (err: unknown) => err instanceof FindError && err.status === 403);

  await seedProfile(db, "alice");
  await seedProfile(db, "bob");
  const saved = await writeFindSignal(db, "alice", {
    action: "set", owner: "alice", signal: { intentions: ["co-founder", "design partners"], openHours: "Mon 9–11 UTC", ttlDays: 1 },
  }, NOW);
  assert.equal(saved.signal?.username, "alice");
  assert.deepEqual(await readOne(db, "alice", NOW + 1000), saved.signal);
  assert.equal(await readOne(db, "alice", NOW + DAY), null);

  await writeFindSignal(db, "bob", { action: "set", owner: "bob", signal: { intentions: ["raising"], ttlDays: 7 } }, NOW + DAY);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM find_signals WHERE username = 'alice'").get()?.n, 0);
  assert.deepEqual((await readMany(db, ["alice", "bob"], NOW + DAY + 1)).map((s) => s.username), ["bob"]);

  await deleteFind(db, "bob");
  assert.equal(await readOne(db, "bob", NOW + DAY + 2), null);
  await writeFindSignal(db, "alice", { action: "clear", owner: "alice" }, NOW + DAY + 2);
  assert.equal(await readOne(db, "alice", NOW + DAY + 2), null);
});

test("unicode open hours normalize cleanly, count code points, and block control/invisible abuse", () => {
  assert.equal(validateFindSignal({ openHours: "平日 18–20 JST · 渋谷" }, "alice", NOW).openHours, "平日 18–20 JST · 渋谷");
  assert.equal(validateFindSignal({ openHours: "Caf\u0065\u0301 9–11" }, "alice", NOW).openHours, "Café 9–11");
  assert.equal(validateFindSignal({ openHours: "👋".repeat(64) }, "alice", NOW).openHours, "👋".repeat(64));
  assert.equal(validateFindSignal({ openHours: "👩‍💻 9–12 UTC" }, "alice", NOW).openHours, "👩‍💻 9–12 UTC");
  assert.equal(validateFindSignal({ intentions: ["raising"], openHours: "\u200b\u200c\ufeff" }, "alice", NOW).openHours, "");
  assert.equal(validateFindSignal({ openHours: "الأحد ١٠–١٢ UTC" }, "alice", NOW).openHours, "الأحد ١٠–١٢ UTC");

  rejects(() => validateFindSignal({ openHours: "👋".repeat(65) }, "alice", NOW));
  rejects(() => validateFindSignal({ intentions: [], openHours: "\u200b\u200c\ufeff" }, "alice", NOW));
  rejects(() => validateFindSignal({ openHours: "Mon\u2028Tue" }, "alice", NOW));
  rejects(() => validateFindSignal({ openHours: "Mon\u2029Tue" }, "alice", NOW));
  rejects(() => validateFindSignal({ openHours: "Mon\u0085Tue" }, "alice", NOW));
  rejects(() => validateFindSignal({ openHours: "\u202e10–12 UTC" }, "alice", NOW));
  rejects(() => validateFindSignal({ openHours: "\u206610–12 UTC\u2069" }, "alice", NOW));
});

test("readFind attaches active signals in one batched query across single, list, and 100-user shortlists", async () => {
  const { sql, db } = sqliteD1();
  let queries = 0;
  const countingDb = {
    prepare(query: string) {
      const stmt = db.prepare(query);
      const wrap = (bound: D1PreparedStatement): D1PreparedStatement => ({
        bind: (...values: unknown[]) => wrap(bound.bind(...values)),
        first: (...args: unknown[]) => { queries++; return (bound.first as (...a: unknown[]) => Promise<unknown>)(...args); },
        all: () => { queries++; return bound.all(); },
        run: () => { queries++; return bound.run(); },
        raw: (...args: unknown[]) => { queries++; return (bound.raw as (...a: unknown[]) => Promise<unknown>)(...args); },
      }) as unknown as D1PreparedStatement;
      return wrap(stmt);
    },
    batch: db.batch.bind(db),
  } as unknown as D1Database;

  try {
    await seedProfile(db, "alice");
    await seedProfile(db, "bob");
    await seedProfile(db, "carol");
    const aliceSaved = await writeFindSignal(db, "alice", {
      action: "set", owner: "alice", signal: { intentions: ["raising"], openHours: "Mon 10 UTC", ttlDays: 7 },
    }, NOW);
    await writeFindSignal(db, "bob", {
      action: "set", owner: "bob", signal: { intentions: ["hiring"], ttlDays: 1 },
    }, NOW);

    // Single lookup: active signal attached, missing/expired signal is null, missing profile stays null.
    queries = 0;
    const single = await readFind(countingDb, new URLSearchParams({ user: "alice" }), NOW + 1000);
    assert.ok("profile" in single && single.profile);
    assert.deepEqual(single.profile.signal, aliceSaved.signal);
    assert.equal(queries, 2);

    const expiredSingle = await readFind(countingDb, new URLSearchParams({ user: "bob" }), NOW + DAY);
    assert.ok("profile" in expiredSingle && expiredSingle.profile);
    assert.equal(expiredSingle.profile.signal, undefined);

    queries = 0;
    assert.deepEqual(await readFind(countingDb, new URLSearchParams({ user: "nobody" }), NOW + 1000), { profile: null });
    assert.equal(queries, 1);

    // List lookup: one query for profiles + one batched query for signals, no stale signals.
    queries = 0;
    const list = await readFind(countingDb, new URLSearchParams({ page: "0" }), NOW + DAY);
    assert.ok("profiles" in list && list.profiles);
    assert.equal(queries, 2);
    const byUser = new Map(list.profiles.map((p) => [p.username, p.signal]));
    assert.deepEqual(byUser.get("alice"), aliceSaved.signal);
    assert.equal(byUser.get("bob"), undefined);
    assert.equal(byUser.get("carol"), undefined);

    // Empty list lookup performs zero signal queries.
    queries = 0;
    const empty = await readFind(countingDb, new URLSearchParams({ q: "no-match-xyz" }), NOW + DAY);
    assert.deepEqual(empty, { profiles: [], more: false });
    assert.equal(queries, 1);

    // Clearing a signal immediately omits the expired field on readFind.
    await writeFindSignal(db, "alice", { action: "clear", owner: "alice" }, NOW + DAY + 1);
    const cleared = await readFind(countingDb, new URLSearchParams({ user: "alice" }), NOW + DAY + 1);
    assert.ok("profile" in cleared && cleared.profile);
    assert.equal(cleared.profile.signal, undefined);

    // Shortlist of 100 users chunks signal reads safely within D1's 100-parameter cap.
    const hundred: string[] = [];
    for (let i = 1; i <= 100; i++) {
      const name = `s${String(i).padStart(3, "0")}`;
      hundred.push(name);
      await seedProfile(db, name);
    }
    await writeFindSignal(db, "s100", {
      action: "set", owner: "s100", signal: { intentions: ["co-founder"], ttlDays: 7 },
    }, NOW);
    const activeMap = await readActiveSignals(db, hundred, NOW + 1000);
    assert.deepEqual([...activeMap.keys()], ["s100"]);
    queries = 0;
    const many = await readFind(countingDb, new URLSearchParams({ users: hundred.join(",") }), NOW + 1000);
    assert.ok("profiles" in many && many.profiles);
    assert.equal(queries, 3);
    assert.equal(many.profiles.length, 100);
    assert.equal(many.profiles.find((p) => p.username === "s100")?.signal?.intentions[0], "co-founder");
    assert.equal(many.profiles.find((p) => p.username === "s001")?.signal, undefined);

    // Corrupt stored signal JSON never emits an empty phantom signal.
    sql.prepare("INSERT INTO find_signals (username, intentions, open_hours, expires_at, updated) VALUES (?, ?, ?, ?, ?)")
      .run("carol", "{not-json", "", NOW + 7 * DAY, NOW);
    assert.equal(await readOne(db, "carol", NOW + 1000), null);
  } finally {
    sql.close();
  }
});

test("readFind filters by intent before pagination, respects expiry, and preserves legacy payloads", async () => {
  const { sql, db } = sqliteD1();
  const listAt = async (values: Record<string, string>, now: number) => {
    const res = await readFind(db, new URLSearchParams(values), now);
    assert.ok("profiles" in res && res.profiles);
    return res;
  };
  try {
    for (let i = 1; i <= 26; i++) {
      const name = `r${String(i).padStart(2, "0")}`;
      await seedProfile(db, name, NOW + i);
      await writeFindSignal(db, name, {
        action: "set", owner: name, signal: { intentions: ["raising"], ttlDays: 7 },
      }, NOW);
    }
    for (let i = 1; i <= 5; i++) {
      const name = `h${String(i).padStart(2, "0")}`;
      await seedProfile(db, name, NOW + 100 + i);
      await writeFindSignal(db, name, {
        action: "set", owner: name, signal: { intentions: ["hiring"], ttlDays: 7 },
      }, NOW);
    }
    for (let i = 1; i <= 5; i++) {
      const name = `e${String(i).padStart(2, "0")}`;
      await seedProfile(db, name, NOW + 200 + i);
      await writeFindSignal(db, name, {
        action: "set", owner: name, signal: { intentions: ["raising"], ttlDays: 1 },
      }, NOW);
    }
    await seedProfile(db, "n01", NOW + 301);
    await seedProfile(db, "n02", NOW + 302);

    // Just before expiry boundary: 5 expiring + 26 long-lived = 31 matching profiles.
    const beforeP0 = await listAt({ intent: "raising", page: "0" }, NOW + DAY - 1);
    assert.equal(beforeP0.more, true);
    assert.deepEqual(
      beforeP0.profiles.map((p) => p.username),
      ["e05", "e04", "e03", "e02", "e01", ...Array.from({ length: 19 }, (_, i) => `r${String(26 - i).padStart(2, "0")}`)],
    );
    const beforeP1 = await listAt({ intent: "raising", page: "1" }, NOW + DAY - 1);
    assert.equal(beforeP1.more, false);
    assert.deepEqual(
      beforeP1.profiles.map((p) => p.username),
      Array.from({ length: 7 }, (_, i) => `r${String(7 - i).padStart(2, "0")}`),
    );

    // At expiry boundary: expiring rows are excluded before pagination, leaving 26 active matches.
    const afterP0 = await listAt({ intent: "raising", page: "0" }, NOW + DAY);
    assert.equal(afterP0.more, true);
    assert.deepEqual(
      afterP0.profiles.map((p) => p.username),
      Array.from({ length: 24 }, (_, i) => `r${String(26 - i).padStart(2, "0")}`),
    );
    assert.ok(afterP0.profiles.every((p) => p.signal?.intentions.includes("raising")));

    const afterP1 = await listAt({ intent: "raising", page: "1" }, NOW + DAY);
    assert.equal(afterP1.more, false);
    assert.deepEqual(afterP1.profiles.map((p) => p.username), ["r02", "r01"]);

    const hiring = await listAt({ intent: "hiring" }, NOW + DAY);
    assert.equal(hiring.more, false);
    assert.deepEqual(hiring.profiles.map((p) => p.username), ["h05", "h04", "h03", "h02", "h01"]);

    // Profiles without an active signal omit the signal key entirely.
    const unfiltered = await listAt({}, NOW + DAY);
    assert.equal(unfiltered.profiles[0].username, "n02");
    assert.equal(unfiltered.profiles[1].username, "n01");
    assert.equal(unfiltered.profiles[2].username, "e05");
    assert.equal(Object.hasOwn(unfiltered.profiles[0], "signal"), false);
    assert.equal(Object.hasOwn(unfiltered.profiles[1], "signal"), false);
    assert.equal(Object.hasOwn(unfiltered.profiles[2], "signal"), false);
  } finally {
    sql.close();
  }
});

test("intent filtering validates SIGNAL_INTENTIONS, combines with filters, and guards malformed JSON", async () => {
  const { sql, db } = sqliteD1();
  const names = async (values: Record<string, string>) => {
    const res = await readFind(db, new URLSearchParams(values), NOW + 1000);
    assert.ok("profiles" in res && res.profiles);
    return res.profiles.map((p) => p.username);
  };
  try {
    await seedProfile(db, "alice", NOW + 50, { role: "Founder", topics: ["AI"], stages: ["Seed"] });
    await seedProfile(db, "bob", NOW + 40, { role: "Founder", topics: ["AI"], stages: ["Seed"] });
    await seedProfile(db, "carol", NOW + 30, { role: "Builder", topics: ["AI"], stages: ["Seed"] });
    await seedProfile(db, "dave", NOW + 20, { role: "Founder", topics: ["AI"], stages: ["Seed"] });
    await seedProfile(db, "bad1", NOW + 10);
    await seedProfile(db, "bad2", NOW + 9);
    await seedProfile(db, "bad3", NOW + 8);

    await writeFindSignal(db, "alice", {
      action: "set", owner: "alice", signal: { intentions: ["raising", "co-founder"], ttlDays: 7 },
    }, NOW);
    await writeFindSignal(db, "bob", {
      action: "set", owner: "bob", signal: { intentions: ["design partners"], ttlDays: 7 },
    }, NOW);
    await writeFindSignal(db, "carol", {
      action: "set", owner: "carol", signal: { openHours: "Fri 2pm PT", ttlDays: 7 },
    }, NOW);

    sql.prepare("INSERT INTO find_signals (username, intentions, open_hours, expires_at, updated) VALUES (?, ?, ?, ?, ?)")
      .run("bad1", "{not-json", "", NOW + 7 * DAY, NOW);
    sql.prepare("INSERT INTO find_signals (username, intentions, open_hours, expires_at, updated) VALUES (?, ?, ?, ?, ?)")
      .run("bad2", '{"a":"raising"}', "", NOW + 7 * DAY, NOW);
    sql.prepare("INSERT INTO find_signals (username, intentions, open_hours, expires_at, updated) VALUES (?, ?, ?, ?, ?)")
      .run("bad3", "[123,true,null]", "", NOW + 7 * DAY, NOW);

    assert.deepEqual(await names({ intent: "raising" }), ["alice"]);
    assert.deepEqual(await names({ intent: " raising " }), ["alice"]);
    assert.deepEqual(await names({ intent: "co-founder" }), ["alice"]);
    assert.deepEqual(await names({ intent: "design partners" }), ["bob"]);
    assert.deepEqual(await names({ intent: "hiring" }), []);
    assert.deepEqual(await names({ intent: "" }), ["alice", "bob", "carol", "dave", "bad1", "bad2", "bad3"]);
    assert.deepEqual(await names({ intent: "   " }), ["alice", "bob", "carol", "dave", "bad1", "bad2", "bad3"]);

    assert.deepEqual(await names({ intent: "raising", role: "Founder", topic: "AI", stage: "Seed" }), ["alice"]);
    assert.deepEqual(await names({ intent: "raising", role: "Builder" }), []);
    assert.deepEqual(await names({ intent: "design partners", match: "alice" }), ["bob"]);
    assert.deepEqual(await names({ intent: "raising", q: "alice" }), ["alice"]);
    assert.deepEqual(await names({ intent: "raising", q: "@bob" }), []);

    const dave = await readFind(db, new URLSearchParams({ user: "dave", intent: "invalid" }), NOW + 1000);
    assert.ok("profile" in dave && dave.profile);
    assert.equal(Object.hasOwn(dave.profile, "signal"), false);
    assert.deepEqual(await names({ users: "dave,alice", intent: "invalid" }), ["alice", "dave"]);

    for (const intent of ["unknown", "Raising", "raising,hiring", "' OR 1=1 --"]) {
      await assert.rejects(
        () => readFind(db, new URLSearchParams({ intent }), NOW + 1000),
        (err: unknown) => err instanceof FindError && err.status === 400,
      );
    }
  } finally {
    sql.close();
  }
});

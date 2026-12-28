import assert from "node:assert/strict";
import test from "node:test";
import { putFind, deleteFind } from "../db/find.ts";
import { FindError, validateFindProfile } from "../lib/find.ts";
import {
  SIGNAL_INTENTIONS, formatSignalExpiry, readFindSignals, validateFindSignal, writeFindSignal,
} from "../lib/find-signals.ts";
import { sqliteD1 } from "./sqlite-d1.ts";

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

async function seedProfile(db: D1Database, username: string) {
  await putFind(db, validateFindProfile({
    role: "Founder", headline: "Building tools", lookingFor: "Partners", topics: ["AI"], stages: ["Seed"],
  }, username, NOW));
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

import { test } from "node:test";
import assert from "node:assert/strict";
import { isPingError, parsePing, pingDay, writePing, PING_MAX_BYTES } from "../lib/ping.ts";

const uid = "2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f";

test("parsePing accepts a daily user ping and event counts", () => {
  const ok = parsePing(
    JSON.stringify({
      uid,
      standalone: true,
      events: { post_open: 2, article_open: 1, bookmark: 1, tab_switch: 3 },
    }),
  );
  assert.deepEqual(ok, {
    uid,
    standalone: 1,
    events: { post_open: 2, article_open: 1, bookmark: 1, tab_switch: 3 },
  });
  const off = parsePing(JSON.stringify({ uid, standalone: 0 }));
  const bare = parsePing(JSON.stringify({ uid }));
  assert.equal("standalone" in off && off.standalone, 0);
  assert.deepEqual("events" in bare && bare.events, {});
});

test("parsePing rejects oversized and invalid payloads", () => {
  const reject = (raw: string) => assert.equal(isPingError(parsePing(raw)), true);
  reject("x".repeat(PING_MAX_BYTES + 1));
  reject("not-json");
  reject("[]");
  reject("{}");
  reject(JSON.stringify({ uid: "not-a-uuid" }));
  reject(JSON.stringify({ uid, standalone: "yes" }));
  reject(JSON.stringify({ uid, events: { clicks: 1 } }));
  reject(JSON.stringify({ uid, events: { post_open: 0 } }));
  reject(JSON.stringify({ uid, events: { post_open: 1.5 } }));
  reject(JSON.stringify({ uid, events: { post_open: 1001 } }));
  reject(JSON.stringify({ uid, events: [] }));
});

test("writePing inserts the user once and upserts event counts", async () => {
  const sql: string[] = [];
  const bound: unknown[][] = [];
  const db = {
    prepare(statement: string) {
      sql.push(statement);
      return {
        bind(...args: unknown[]) {
          bound.push(args);
          return { statement, args };
        },
      };
    },
    async batch(statements: unknown[]) {
      this.batched = statements.length;
    },
    batched: 0,
  };
  await writePing(
    db,
    { uid, standalone: 1, events: { post_open: 2, tab_switch: 1 } },
    "2026-12-05",
  );
  assert.equal(db.batched, 3);
  assert.match(sql[0], /INSERT OR IGNORE INTO daily_users/);
  assert.deepEqual(bound[0], ["2026-12-05", uid, 1]);
  assert.match(sql[1], /INSERT INTO daily_events[\s\S]*ON CONFLICT\(day, name\) DO UPDATE SET n = n \+ excluded\.n/);
  assert.deepEqual(bound[1], ["2026-12-05", "post_open", 2]);
  assert.deepEqual(bound[2], ["2026-12-05", "tab_switch", 1]);
  assert.equal(pingDay(Date.UTC(2026, 11, 5, 23, 30)), "2026-12-05");
});

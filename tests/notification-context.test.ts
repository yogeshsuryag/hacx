import { test } from "node:test";
import assert from "node:assert/strict";
import { loadNotificationContexts } from "../lib/notification-context.ts";

test("notification parent contexts skip cached and in-flight ids and cap concurrency", async () => {
  const inFlight = new Set([2]);
  const fetched: number[] = [];
  const cached = new Set([1]);
  let active = 0;
  let peak = 0;
  await loadNotificationContexts([1, 2, 3, 3, 4, 5, 6], cached, inFlight, async id => {
    fetched.push(id);
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 1));
    active--;
    return id;
  }, (id, value) => { assert.equal(id, value); cached.add(id); }, 2);
  assert.deepEqual(fetched.sort(), [3, 4, 5, 6]);
  assert.equal(peak, 2);
  assert.deepEqual([...inFlight], [2]);
});

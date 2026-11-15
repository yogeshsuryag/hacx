import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runScheduledDispatch } from "../lib/push-dispatch.ts";

test("scheduled dispatch calls the shared dispatcher directly without HTTP credentials", async () => {
  let dispatches = 0;
  const result = await runScheduledDispatch(async () => {
    dispatches++;
    return { busy: false, scanned: 12, accepted: 1, more: false };
  });
  assert.equal(dispatches, 1);
  assert.deepEqual(result, { dispatches: 1, scanned: 12, accepted: 1, more: false, busy: false });
  const worker = await readFile(new URL("../worker/index.ts", import.meta.url), "utf8");
  assert.match(worker, /scheduled\(_event: ScheduledEvent, env: AppEnv\)/);
  assert.match(worker, /runScheduledDispatch\(\(\) => dispatchPushReplies\(database\(\), env/);
  assert.doesNotMatch(worker, /OAI-Sites-Authorization|HACX_SITE_ACCESS|\/api\/push\/dispatch/);
  const scheduled = worker.slice(worker.indexOf("async scheduled"));
  assert.doesNotMatch(scheduled, /fetch\(/);
});

test("scheduled dispatch stops on a held lease and bounds backlog draining", async () => {
  let calls = 0;
  const busy = await runScheduledDispatch(async () => {
    calls++;
    return { busy: true, scanned: 0, accepted: 0, more: false };
  });
  assert.equal(calls, 1);
  assert.equal(busy.busy, true);
  calls = 0;
  const backlog = await runScheduledDispatch(async () => {
    calls++;
    return { busy: false, scanned: 12, accepted: 0, more: true };
  });
  assert.equal(calls, 8);
  assert.equal(backlog.more, true);
});

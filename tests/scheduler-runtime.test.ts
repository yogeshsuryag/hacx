import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("the app Worker's Cron handler invokes push dispatch locally, not through a Site HTTP route", async () => {
  const worker = await readFile(new URL("../worker/index.ts", import.meta.url), "utf8");
  assert.match(worker, /async scheduled\(_event: ScheduledEvent, env: AppEnv\)/);
  assert.match(worker, /runScheduledDispatch\(\(\) => dispatchPushReplies\(database\(\), env/);
  assert.doesNotMatch(worker, /OAI-Sites-Authorization|HACX_SITE_ACCESS|\/api\/push\/dispatch/);
  assert.doesNotMatch(worker.slice(worker.indexOf("async scheduled")), /fetch\(/);
});

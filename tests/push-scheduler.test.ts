import { test } from "node:test";
import assert from "node:assert/strict";
import { runReplySchedule } from "../scheduler/worker.ts";

const env = { HACX_DISPATCH_KEY: "a".repeat(64), HACX_SITE_ACCESS: "fixture-site-access" };
const answer = (more = false, busy = false) => Response.json({ more, busy, scanned: busy ? 0 : 12, accepted: busy ? 0 : 1 });
test("scheduler sends both credentials only to the exact private dispatch URL and drains bounded batches", async () => {
  let requests = 0;
  const result = await runReplySchedule(env, async (url, init) => {
    requests++;
    assert.equal(url, "https://hacx.fastgnome256.chatgpt.site/api/push/dispatch");
    assert.equal(init?.method, "POST"); assert.equal(init?.redirect, "manual");
    assert.equal(new Headers(init?.headers).get("Authorization"), `Bearer ${env.HACX_DISPATCH_KEY}`);
    assert.equal(new Headers(init?.headers).get("OAI-Sites-Authorization"), `Bearer ${env.HACX_SITE_ACCESS}`);
    assert.ok(init?.signal);
    return answer(requests < 3);
  });
  assert.deepEqual(result, { dispatches: 3, scanned: 36, accepted: 3, more: false, busy: false });
  requests = 0;
  const backlog = await runReplySchedule(env, async () => { requests++; return answer(true); });
  assert.equal(requests, 8); assert.equal(backlog.more, true);
});
test("scheduler stops when another dispatcher holds the lease", async () => {
  let requests = 0;
  const result = await runReplySchedule(env, async () => { requests++; return answer(false, true); });
  assert.equal(requests, 1); assert.equal(result.busy, true);
});
test("scheduler rejects login pages, failures and malformed receipts without echoing credentials", async () => {
  const secretError = new Error(JSON.stringify(env));
  for (const fetcher of [
    async () => new Response(null, { status: 302, headers: { Location: "https://other.example/" } }),
    async () => new Response("login", { headers: { "Content-Type": "text/html" } }),
    async () => new Response("private error", { status: 503 }),
    async () => Response.json({ busy: false, more: true, scanned: 1000, accepted: 0 }),
    async () => Response.json({ busy: "false", more: false, scanned: 0, accepted: 0 }),
    async () => new Response("invalid", { headers: { "Content-Type": "application/json" } }),
    async () => { throw secretError; },
  ]) await assert.rejects(runReplySchedule(env, fetcher), error => {
    assert.ok(error instanceof Error);
    assert.equal(error.message.includes(env.HACX_DISPATCH_KEY), false);
    assert.equal(error.message.includes(env.HACX_SITE_ACCESS), false);
    return true;
  });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { limitedHTML } from "../lib/limited-html.ts";

test("preview body reader cancels a never-ending stream when its overall deadline aborts", async () => {
  let cancelled = false;
  const response = new Response(new ReadableStream<Uint8Array>({
    start() {},
    cancel() { cancelled = true; },
  }));
  const controller = new AbortController();
  const started = Date.now();
  const timer = setTimeout(() => controller.abort(), 25);
  try {
    assert.equal(await limitedHTML(response, controller.signal), "");
    assert.ok(Date.now() - started < 500);
    assert.equal(cancelled, true);
  } finally { clearTimeout(timer); }
});

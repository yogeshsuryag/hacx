import { test } from "node:test";
import assert from "node:assert/strict";
import { upstream } from "../lib/hn.ts";

test("concurrent readers share a request and recover from a temporary upstream failure", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return calls === 1
      ? new Response("", { status: 503 })
      : Response.json({ id: 123 });
  };
  try {
    const values = await Promise.all([
      upstream("https://example.test/retry"),
      upstream("https://example.test/retry"),
    ]);
    assert.deepEqual(values, [{ id: 123 }, { id: 123 }]);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test("a recent cached response remains usable during an outage", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ id: 456 });
    await upstream("https://example.test/stale", 0);
    globalThis.fetch = async () => {
      throw new TypeError("Network failed");
    };
    assert.deepEqual(await upstream("https://example.test/stale"), { id: 456 });
  } finally {
    globalThis.fetch = original;
  }
});

test("permanent errors and old cached data remain errors", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => {
      calls++;
      return new Response("", { status: 404 });
    };
    await assert.rejects(upstream("https://example.test/missing"), /404/);
    assert.equal(calls, 1);
    globalThis.fetch = async () => Response.json({ id: 789 });
    await upstream("https://example.test/expired", -600001);
    globalThis.fetch = async () => new Response("", { status: 503 });
    await assert.rejects(upstream("https://example.test/expired"), /503/);
  } finally {
    globalThis.fetch = original;
  }
});
